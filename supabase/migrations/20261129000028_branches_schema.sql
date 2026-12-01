









begin;


create table public.branches (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[a-z0-9][a-z0-9-]{1,29}$'),
  nombre text not null check (length(trim(nombre)) between 1 and 100),
  direccion text not null default '' check (length(direccion) <= 300),
  telefono text not null default '' check (length(telefono) <= 60),
  correo text not null default '' check (length(correo) <= 160),
  horario jsonb not null default '{}'::jsonb check (jsonb_typeof(horario) = 'object'),
  zona_horaria text not null default 'America/La_Paz',
  activa boolean not null default true,
  es_principal boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not es_principal or activa)
);
create unique index branches_una_principal on public.branches (es_principal) where es_principal;
comment on table public.branches is 'Sucursales del gimnasio. Exactamente una es la principal (destino por defecto de administración y clientes).';

insert into public.branches (codigo, nombre, es_principal) values ('principal', 'Sucursal principal', true);

update public.branches b
   set direccion = left(s.direccion, 300), telefono = left(s.telefono, 60), correo = left(s.correo, 160),
       horario = case when jsonb_typeof(s.horario) = 'object' then s.horario else '{}'::jsonb end
  from public.gym_settings s
 where b.es_principal;

create function public.validate_branch() returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.zona_horaria) then
    raise exception 'Zona horaria no válida';
  end if;
  if tg_op = 'UPDATE' and old.es_principal
     and (not new.es_principal or not new.activa)
     and coalesce(current_setting('app.principal_swap', true), '') <> 'on' then
    raise exception 'La sucursal principal no puede desactivarse ni dejar de serlo; usa set_principal_branch';
  end if;
  return new;
end $$;
create trigger branches_validate before insert or update on public.branches
  for each row execute function public.validate_branch();

create function public.protect_principal_branch() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.es_principal then raise exception 'No se puede eliminar la sucursal principal'; end if;
  return old;
end $$;
create trigger branches_protect_principal before delete on public.branches
  for each row execute function public.protect_principal_branch();

create trigger branches_updated_at before update on public.branches
  for each row execute function public.set_updated_at();


create function public.main_branch_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.branches where es_principal
$$;


alter table public.staff_accounts
  add column branch_id uuid not null default public.main_branch_id() references public.branches (id);
create index staff_accounts_branch on public.staff_accounts (branch_id);
comment on column public.staff_accounts.branch_id is 'Sucursal donde trabaja. Un entrenador solo figura en esta sucursal. El administrador no usa este campo.';


create function public.current_branch_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select s.branch_id from public.staff_accounts s where s.user_id = auth.uid() and s.activo),
    (select b.id from public.branches b where b.es_principal)
  )
$$;


create function public.set_principal_branch(p_branch uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.current_gym_role() <> 'admin' then
    raise exception 'Solo administración puede cambiar la sucursal principal';
  end if;
  if not exists (select 1 from public.branches where id = p_branch and activa) then
    raise exception 'La sucursal no existe o está inactiva';
  end if;
  perform set_config('app.principal_swap', 'on', true);
  update public.branches set es_principal = false where es_principal and id <> p_branch;
  update public.branches set es_principal = true where id = p_branch;
  perform set_config('app.principal_swap', 'off', true);
end $$;


alter table public.classes                add column branch_id uuid not null default public.current_branch_id() references public.branches (id);
alter table public.payments               add column branch_id uuid not null default public.current_branch_id() references public.branches (id);
alter table public.gym_attendance         add column branch_id uuid not null default public.current_branch_id() references public.branches (id);
alter table public.cash_register_sessions add column branch_id uuid not null default public.current_branch_id() references public.branches (id);
alter table public.pos_sales              add column branch_id uuid not null default public.current_branch_id() references public.branches (id);
alter table public.operating_expenses     add column branch_id uuid not null default public.current_branch_id() references public.branches (id);

create index classes_branch_fecha     on public.classes (branch_id, fecha);
create index payments_branch_created  on public.payments (branch_id, created_at);
create index attendance_branch_fecha  on public.gym_attendance (branch_id, fecha);
create index cash_sessions_branch     on public.cash_register_sessions (branch_id, inicio);
create index pos_sales_branch_created on public.pos_sales (branch_id, created_at);
create index expenses_branch_created  on public.operating_expenses (branch_id, created_at);


do $$ declare v_name text; begin
  select c.conname into v_name
    from pg_constraint c
   where c.conrelid = 'public.classes'::regclass and c.contype = 'u'
     and (select array_agg(a.attname::text order by a.attname::text)
            from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any (c.conkey))
         = array['fecha', 'hora_inicio', 'nombre'];
  if v_name is null then raise exception 'No se encontró la restricción única de classes (nombre, fecha, hora_inicio)'; end if;
  execute format('alter table public.classes drop constraint %I', v_name);
end $$;
alter table public.classes add constraint classes_branch_nombre_fecha_hora_key unique (branch_id, nombre, fecha, hora_inicio);



create function public.forbid_branch_change() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.branch_id is distinct from old.branch_id
     and coalesce(current_setting('app.branch_reassign', true), '') <> 'on' then
    raise exception 'La sucursal de un registro no se puede cambiar; corrige con un registro nuevo';
  end if;
  return new;
end $$;
create trigger classes_branch_fixed                before update on public.classes                for each row execute function public.forbid_branch_change();
create trigger payments_branch_fixed               before update on public.payments               for each row execute function public.forbid_branch_change();
create trigger gym_attendance_branch_fixed         before update on public.gym_attendance         for each row execute function public.forbid_branch_change();
create trigger cash_register_sessions_branch_fixed before update on public.cash_register_sessions for each row execute function public.forbid_branch_change();
create trigger pos_sales_branch_fixed              before update on public.pos_sales              for each row execute function public.forbid_branch_change();
create trigger operating_expenses_branch_fixed     before update on public.operating_expenses     for each row execute function public.forbid_branch_change();


comment on column public.gym_settings.telefono  is 'En desuso a partir del Sprint 7: el dato vive en branches. Se mantiene sincronizado con la sucursal principal.';
comment on column public.gym_settings.correo    is 'En desuso a partir del Sprint 7: ver branches.';
comment on column public.gym_settings.direccion is 'En desuso a partir del Sprint 7: ver branches.';
comment on column public.gym_settings.horario   is 'En desuso a partir del Sprint 7: ver branches.';
create function public.sync_main_branch_from_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.branches
     set direccion = left(new.direccion, 300), telefono = left(new.telefono, 60), correo = left(new.correo, 160),
         horario = case when jsonb_typeof(new.horario) = 'object' then new.horario else '{}'::jsonb end
   where es_principal;
  return new;
end $$;
create trigger gym_settings_sync_main_branch after insert or update on public.gym_settings
  for each row execute function public.sync_main_branch_from_settings();


alter table public.branches enable row level security;
create policy "Sucursales visibles con sesión" on public.branches for select to authenticated
  using (activa or public.current_gym_role() = 'admin');
create policy "Admin gestiona sucursales" on public.branches for all to authenticated
  using (public.current_gym_role() = 'admin') with check (public.current_gym_role() = 'admin');
revoke all on public.branches from anon, authenticated;
grant select, insert, update, delete on public.branches to authenticated;
grant all on public.branches to service_role;


revoke all on function public.main_branch_id(), public.current_branch_id(), public.set_principal_branch(uuid) from public, anon;

grant execute on function public.main_branch_id(), public.current_branch_id() to authenticated, service_role;
grant execute on function public.set_principal_branch(uuid) to authenticated, service_role;





drop function public.generar_clases(integer);
create function public.generar_clases(p_semanas integer default 6, p_branch uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch uuid;
  v_principal boolean;
  v_dia date := current_date;
  v_fin date;
  v_count integer := 0;
  v_insertados integer;
begin
  if p_semanas is null or p_semanas < 1 or p_semanas > 26 then
    raise exception 'Las semanas deben estar entre 1 y 26';
  end if;
  select b.id, b.es_principal into v_branch, v_principal
    from public.branches b
   where b.id = coalesce(p_branch, (select m.id from public.branches m where m.es_principal)) and b.activa;
  if v_branch is null then
    raise exception 'La sucursal no existe o está inactiva';
  end if;
  v_fin := current_date + (p_semanas * 7);

  while v_dia < v_fin loop
    insert into public.classes (branch_id, nombre, entrenador, fecha, hora_inicio, hora_fin, capacidad)
    select
      v_branch,
      t.nombre,
      case when v_principal then t.entrenador else 'Por asignar' end,
      v_dia,
      t.hora,
      t.hora + interval '1 hour',
      t.capacidad
    from (values
      
      ('CrossFit',  'Jorge Ramírez', time '07:00', 16, 1),
      ('Spinning',  'Ana Torres',    time '09:00', 20, 1),
      ('Funcional', 'Carlos Pérez',  time '18:00', 24, 1),
      ('Yoga',      'María López',   time '20:00', 18, 1),
      ('CrossFit',  'Jorge Ramírez', time '07:00', 16, 3),
      ('Spinning',  'Ana Torres',    time '09:00', 20, 3),
      ('Funcional', 'Carlos Pérez',  time '18:00', 24, 3),
      ('Yoga',      'María López',   time '20:00', 18, 3),
      
      ('Yoga',      'María López',   time '07:00', 18, 2),
      ('Zumba',     'Ana Torres',    time '09:00', 30, 2),
      ('CrossFit',  'Jorge Ramírez', time '18:00', 16, 2),
      ('Spinning',  'Ana Torres',    time '20:00', 20, 2),
      ('Yoga',      'María López',   time '07:00', 18, 4),
      ('Zumba',     'Ana Torres',    time '09:00', 30, 4),
      ('CrossFit',  'Jorge Ramírez', time '18:00', 16, 4),
      ('Spinning',  'Ana Torres',    time '20:00', 20, 4),
      
      ('Funcional', 'Carlos Pérez',  time '07:00', 24, 5),
      ('Spinning',  'Ana Torres',    time '09:00', 20, 5),
      ('Funcional', 'Carlos Pérez',  time '18:00', 24, 5),
      ('Yoga',      'María López',   time '20:00', 18, 5),
      
      ('Open Gym',  'Staff',         time '09:00', 40, 6),
      ('Spinning',  'Ana Torres',    time '10:30', 20, 6)
    ) as t(nombre, entrenador, hora, capacidad, dow)
    where extract(dow from v_dia) = t.dow
    on conflict (branch_id, nombre, fecha, hora_inicio) do nothing;

    get diagnostics v_insertados = row_count;
    v_count := v_count + v_insertados;
    v_dia := v_dia + 1;
  end loop;

  return v_count;
end;
$$;
revoke all on function public.generar_clases(integer, uuid) from public, anon, authenticated;
grant execute on function public.generar_clases(integer, uuid) to service_role;

commit;
