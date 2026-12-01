-- RPC de métricas de reservas sin exponer filas individuales.
-- Redefinición de current_gym_role() sin fallback por correo electrónico.

-- Redefinir current_gym_role() eliminando el fallback por correo electrónico.
-- El rol debe depender exclusivamente de app_metadata.gym_role.
-- Un usuario sin rol explícito se considera 'member'.
create or replace function public.current_gym_role()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    auth.jwt() -> 'app_metadata' ->> 'gym_role',
    'member'
  );
$$;

-- Endurecimiento: revocar EXECUTE de PUBLIC y anon, conservar explícitamente
-- el permiso de authenticated (usado por políticas RLS y por el frontend).
revoke execute on function public.current_gym_role() from public, anon;
grant execute on function public.current_gym_role() to authenticated;

-- RPC: conteos de reservas confirmadas por clase.
-- Solo accesible para roles admin y reception. No expone filas individuales.
create or replace function public.booking_counts_by_class(p_class_ids uuid[])
returns table (class_id uuid, confirmed_count integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Rechazar roles no autorizados con error explícito de autorización.
  if public.current_gym_role() not in ('admin', 'reception') then
    raise exception 'No autorizado: se requiere rol admin o reception'
      using errcode = '42501';
  end if;

  -- Lista nula o vacía: no hay filas que devolver.
  if p_class_ids is null then
    return;
  end if;

  return query
    select class_id, count(*)::integer
    from public.bookings
    where estado = 'confirmada'
      and class_id = any(p_class_ids)
    group by class_id;
end;
$$;

grant execute on function public.booking_counts_by_class(uuid[]) to authenticated;
