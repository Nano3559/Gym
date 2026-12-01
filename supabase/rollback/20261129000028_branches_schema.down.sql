


begin;
do $$ begin
  if (select count(*) from public.branches) > 1 then
    raise exception 'Hay % sucursales: la reversión perdería la separación por sucursal. Fusiona o elimina las demás primero.', (select count(*) from public.branches);
  end if;
  if exists (select 1 from public.classes group by nombre, fecha, hora_inicio having count(*) > 1) then
    raise exception 'Hay clases duplicadas entre sucursales: no se puede restaurar la unicidad original';
  end if;
end $$;

drop trigger gym_settings_sync_main_branch on public.gym_settings;
drop function public.sync_main_branch_from_settings();

drop trigger classes_branch_fixed on public.classes;
drop trigger payments_branch_fixed on public.payments;
drop trigger gym_attendance_branch_fixed on public.gym_attendance;
drop trigger cash_register_sessions_branch_fixed on public.cash_register_sessions;
drop trigger pos_sales_branch_fixed on public.pos_sales;
drop trigger operating_expenses_branch_fixed on public.operating_expenses;
drop function public.forbid_branch_change();

alter table public.classes drop constraint classes_branch_nombre_fecha_hora_key;
drop function public.generar_clases(integer, uuid);
alter table public.classes add constraint classes_nombre_fecha_hora_inicio_key unique (nombre, fecha, hora_inicio);

alter table public.classes                drop column branch_id;
alter table public.payments               drop column branch_id;
alter table public.gym_attendance         drop column branch_id;
alter table public.cash_register_sessions drop column branch_id;
alter table public.pos_sales              drop column branch_id;
alter table public.operating_expenses     drop column branch_id;
alter table public.staff_accounts         drop column branch_id;

drop function public.current_branch_id();
drop function public.set_principal_branch(uuid);
drop function public.main_branch_id();
drop table public.branches;
drop function public.validate_branch();
drop function public.protect_principal_branch();

comment on column public.gym_settings.telefono  is null;
comment on column public.gym_settings.correo    is null;
comment on column public.gym_settings.direccion is null;
comment on column public.gym_settings.horario   is null;


create or replace function public.generar_clases(p_semanas integer default 6)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dia date := current_date;
  v_fin date := current_date + (p_semanas * 7);
  v_count integer := 0;
  v_insertados integer;
begin
  
  
  while v_dia < v_fin loop
    insert into public.classes (nombre, entrenador, fecha, hora_inicio, hora_fin, capacidad)
    select
      t.nombre,
      t.entrenador,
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
    on conflict (nombre, fecha, hora_inicio) do nothing;

    get diagnostics v_insertados = row_count;
    v_count := v_count + v_insertados;
    v_dia := v_dia + 1;
  end loop;

  return v_count;
end;
$$;
revoke all on function public.generar_clases(integer) from public, anon, authenticated;
grant execute on function public.generar_clases(integer) to service_role;
commit;
