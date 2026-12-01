-- Corrección de conflicto de nombre de columna en booking_counts_by_class.
-- La consulta SQL usaba referencias sin calificar a class_id, que entraban en
-- conflicto con la columna de salida declarada en RETURNS TABLE.
-- Se califica explícitamente la tabla bookings con el alias b.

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
    select b.class_id, count(*)::integer
    from public.bookings b
    where b.estado = 'confirmada'
      and b.class_id = any(p_class_ids)
    group by b.class_id;
end;
$$;

-- Conservar el endurecimiento de permisos aplicado en la migración 000028.
revoke execute on function public.booking_counts_by_class(uuid[]) from public, anon;
grant execute on function public.booking_counts_by_class(uuid[]) to authenticated;
