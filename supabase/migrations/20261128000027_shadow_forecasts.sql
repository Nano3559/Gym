

begin;
create table public.progress_shadow_forecasts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.progress_profiles(user_id) on delete cascade,
  as_of date not null,
  timezone text not null,
  method_version text not null check(method_version='shadow-v1'),
  operation_id uuid not null,
  record jsonb not null check(jsonb_typeof(record)='object'),
  created_at timestamptz not null default now(),
  unique(user_id,operation_id), unique(user_id,timezone,as_of)
);
create index shadow_forecast_history on public.progress_shadow_forecasts(user_id,timezone,as_of desc);
alter table public.progress_shadow_forecasts enable row level security;
create policy shadow_forecast_own on public.progress_shadow_forecasts for select to authenticated using(user_id=auth.uid());
revoke all on public.progress_shadow_forecasts from anon,authenticated;
grant select on public.progress_shadow_forecasts to authenticated;

create function public.get_shadow_forecasts(p_timezone text) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare v_user uuid:=auth.uid();
begin
  if v_user is null then raise exception 'Inicia sesión'; end if;
  if not exists(select 1 from pg_catalog.pg_timezone_names where name=p_timezone) then raise exception 'Zona horaria no válida'; end if;
  return coalesce((select jsonb_agg(h order by h.as_of desc) from (
    select * from public.progress_shadow_forecasts where user_id=v_user and timezone=p_timezone order by as_of desc limit 52) h),'[]'::jsonb);
end $$;


create function public.save_shadow_forecast(p_record jsonb,p_operation uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_id uuid; v_zone text; v_day date; v_last date; v_paused boolean; h jsonb; v_expected int[]:=array[7,28,84]; i int:=0;
begin
  if v_user is null then raise exception 'Inicia sesión'; end if;
  if p_operation is null or jsonb_typeof(p_record) is distinct from 'object' or pg_column_size(p_record)>65536 then raise exception 'Registro no válido'; end if;
  perform 1 from public.progress_profiles where user_id=v_user for update;
  if not found then raise exception 'Completa tu perfil'; end if;
  select estimates_paused into v_paused from public.progress_profiles where user_id=v_user;
  if v_paused is true then raise exception 'Estimaciones suspendidas'; end if;
  select id into v_id from public.progress_shadow_forecasts where user_id=v_user and operation_id=p_operation;
  if found then return v_id; end if;
  v_zone:=p_record->>'timezone'; v_day:=(p_record->>'asOf')::date;
  if not exists(select 1 from pg_catalog.pg_timezone_names where name=v_zone) then raise exception 'Zona horaria no válida'; end if;
  if v_day is null or v_day<>(now() at time zone v_zone)::date-1 then raise exception 'La emisión debe corresponder a ayer'; end if;
  if p_record->>'version' is distinct from 'shadow-v1' or jsonb_typeof(p_record->'candidate') is distinct from 'object'
    or jsonb_typeof(p_record->'candidate'->'horizons') is distinct from 'array' or jsonb_array_length(p_record->'candidate'->'horizons')<>3
    or (p_record->'constant'->>'anchor')::numeric is null or (p_record->'constant'->>'anchor')::numeric not between 20 and 500
    then raise exception 'Registro no válido'; end if;
  for h in select * from jsonb_array_elements(p_record->'candidate'->'horizons') loop
    i:=i+1;
    if (h->>'days')::int is distinct from v_expected[i] or (h->>'targetDay')::date is distinct from v_day+v_expected[i]
      or (h->>'point')::numeric is null or (h->>'lo')::numeric is null or (h->>'hi')::numeric is null
      or (h->>'point')::numeric not between 19 and 501
      or (h->>'lo')::numeric>(h->>'point')::numeric or (h->>'hi')::numeric<(h->>'point')::numeric
      then raise exception 'Valores fuera de los límites del método'; end if;
  end loop;
  if p_record->'incumbent' is not null and jsonb_typeof(p_record->'incumbent')<>'null' then
    if (p_record->'incumbent'->>'projected')::numeric is null or (p_record->'incumbent'->>'projected')::numeric not between 19 and 501
      or (p_record->'incumbent'->>'targetDay')::date is distinct from v_day+7 then raise exception 'Valores fuera de los límites del método'; end if;
  end if;
  select max(as_of) into v_last from public.progress_shadow_forecasts where user_id=v_user and timezone=v_zone;
  if v_last is not null and v_day-v_last<7 then raise exception 'Espera siete días entre emisiones'; end if;
  insert into public.progress_shadow_forecasts(user_id,as_of,timezone,method_version,operation_id,record)
    values(v_user,v_day,v_zone,'shadow-v1',p_operation,p_record) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.get_shadow_forecasts(text) from public;
revoke all on function public.save_shadow_forecast(jsonb,uuid) from public;
grant execute on function public.get_shadow_forecasts(text),public.save_shadow_forecast(jsonb,uuid) to authenticated;
commit;
