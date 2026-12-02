

begin;







create or replace function public.current_gym_role()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := coalesce(auth.jwt() -> 'app_metadata' ->> 'gym_role', 'member');
begin
  if v_role in ('reception', 'trainer') and not exists (
    select 1 from public.staff_accounts s
     where s.user_id = auth.uid() and s.activo
  ) then
    return 'disabled';
  end if;
  return v_role;
end;
$$;




drop policy if exists "Crear pagos propios" on public.payments;
create policy "Crear pagos propios"
  on public.payments for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and estado_pago = 'pendiente'
    and membership_id is null
  );





create or replace function public.guard_profile_plan()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.plan_id is distinct from old.plan_id
     and coalesce(current_setting('app.plan_change', true), '') <> 'on'
     and public.current_gym_role() not in ('admin', 'reception') then
    raise exception 'Solo recepción o administración cambian el plan de un socio';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_plan on public.profiles;
create trigger profiles_guard_plan
  before update of plan_id on public.profiles
  for each row execute function public.guard_profile_plan();






create or replace function public.procesar_pago_exitoso(
  p_transaction_id text,
  p_user_id uuid,
  p_plan_id uuid,
  p_monto numeric,
  p_metodo_pago text
)
returns public.memberships
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_duration integer;
  v_precio numeric;
  v_membership public.memberships;
  v_existing_payment public.payments;
  v_rows_updated integer;
begin
  if auth.uid() is null or public.current_gym_role() not in ('admin', 'reception') then
    raise exception 'Solo recepción o administración registran pagos';
  end if;
  if p_user_id is null then
    raise exception 'El socio es obligatorio';
  end if;
  if nullif(trim(p_transaction_id), '') is null or p_monto is null or p_monto < 0 then
    raise exception 'Los datos del pago no son válidos';
  end if;
  if p_metodo_pago is null
     or p_metodo_pago not in ('qr', 'efectivo', 'transferencia', 'tarjeta', 'yape_plin') then
    raise exception 'Método de pago no válido';
  end if;

  select duracion_dias, precio into v_duration, v_precio
    from public.plans
   where id = p_plan_id;
  if v_duration is null then raise exception 'El plan seleccionado no existe'; end if;
  if p_monto < v_precio then
    raise exception 'El monto no cubre el precio del plan';
  end if;

  select * into v_existing_payment
    from public.payments
   where transaction_id = p_transaction_id
   for update;
  if found and v_existing_payment.user_id <> p_user_id then
    raise exception 'La referencia del pago ya está asociada a otro socio';
  end if;
  if found and v_existing_payment.estado_pago = 'completado'
     and v_existing_payment.membership_id is not null then
    select * into v_membership
      from public.memberships
     where id = v_existing_payment.membership_id;
    if found then return v_membership; end if;
  end if;

  insert into public.payments (
    user_id, plan_id, monto, metodo_pago, estado_pago, transaction_id, cashier_id
  )
  values (
    p_user_id, p_plan_id, p_monto, p_metodo_pago, 'completado', p_transaction_id, auth.uid()
  )
  on conflict (transaction_id) do update
    set estado_pago = 'completado',
        plan_id = excluded.plan_id,
        monto = excluded.monto,
        metodo_pago = excluded.metodo_pago,
        cashier_id = excluded.cashier_id
    where payments.user_id = excluded.user_id;
  get diagnostics v_rows_updated = row_count;
  if v_rows_updated = 0 then
    raise exception 'No se pudo asociar el pago al socio';
  end if;

  select * into v_membership
    from public.memberships
   where user_id = p_user_id and estado in ('activa', 'congelada')
   order by fecha_vencimiento desc
   limit 1
   for update;

  if found then
    update public.memberships
       set plan_id = p_plan_id,
           fecha_inicio = case
             when fecha_vencimiento > current_timestamp then fecha_inicio
             else current_timestamp
           end,
           fecha_vencimiento = greatest(fecha_vencimiento, current_timestamp)
             + make_interval(days => v_duration),
           estado = 'activa',
           congelada_desde = null,
           congelada_hasta = null
     where id = v_membership.id
     returning * into v_membership;
  else
    insert into public.memberships (
      user_id, plan_id, fecha_inicio, fecha_vencimiento, estado
    )
    values (
      p_user_id, p_plan_id, current_timestamp,
      current_timestamp + make_interval(days => v_duration), 'activa'
    )
    returning * into v_membership;
  end if;

  update public.payments
     set membership_id = v_membership.id
   where transaction_id = p_transaction_id and user_id = p_user_id;

  perform set_config('app.plan_change', 'on', true);
  update public.profiles set plan_id = p_plan_id where id = p_user_id;
  perform set_config('app.plan_change', 'off', true);
  return v_membership;
end;
$$;
revoke all on function public.procesar_pago_exitoso(text, uuid, uuid, numeric, text) from public, anon;
grant execute on function public.procesar_pago_exitoso(text, uuid, uuid, numeric, text) to authenticated;

commit;
