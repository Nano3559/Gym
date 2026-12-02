




begin;

create or replace function public.can_access_branch(p_branch uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.current_gym_role() = 'admin' or p_branch = public.current_branch_id()
$$;
revoke all on function public.can_access_branch(uuid) from public, anon;
grant execute on function public.can_access_branch(uuid) to authenticated, service_role;


drop policy if exists "Staff ve registros de asistencia" on public.gym_attendance;
create policy "Staff ve registros de asistencia"
  on public.gym_attendance for select to authenticated
  using (public.current_gym_role() in ('admin', 'reception', 'trainer') and public.can_access_branch(branch_id));
drop policy if exists "Recepción registra asistencia" on public.gym_attendance;
create policy "Recepción registra asistencia"
  on public.gym_attendance for insert to authenticated
  with check (
    staff_id = auth.uid()
    and public.current_gym_role() in ('admin', 'reception', 'trainer')
    and public.can_access_branch(branch_id)
  );


drop policy if exists "Staff lee cajas" on public.cash_register_sessions;
create policy "Staff lee cajas"
  on public.cash_register_sessions for select to authenticated
  using (public.current_gym_role() in ('admin', 'reception') and public.can_access_branch(branch_id));
drop policy if exists "Staff abre caja propia" on public.cash_register_sessions;
create policy "Staff abre caja propia"
  on public.cash_register_sessions for insert to authenticated
  with check (
    staff_id = auth.uid()
    and public.current_gym_role() in ('admin', 'reception')
    and public.can_access_branch(branch_id)
  );
drop policy if exists "Staff cierra caja propia" on public.cash_register_sessions;
create policy "Staff cierra caja propia"
  on public.cash_register_sessions for update to authenticated
  using (
    staff_id = auth.uid()
    and cierre is null
    and public.current_gym_role() in ('admin', 'reception')
    and public.can_access_branch(branch_id)
  )
  with check (
    staff_id = auth.uid()
    and public.current_gym_role() in ('admin', 'reception')
    and public.can_access_branch(branch_id)
  );


drop policy if exists "Staff consulta historial de pagos" on public.payments;
create policy "Staff consulta historial de pagos"
  on public.payments for select to authenticated
  using (public.current_gym_role() in ('admin', 'reception') and public.can_access_branch(branch_id));


drop policy if exists "Staff lee ventas POS por rol" on public.pos_sales;
create policy "Staff lee ventas POS por rol"
  on public.pos_sales for select to authenticated
  using (public.current_gym_role() in ('admin', 'reception') and public.can_access_branch(branch_id));

drop policy if exists "Staff lee detalle POS por rol" on public.pos_sale_items;
create policy "Staff lee detalle POS por rol"
  on public.pos_sale_items for select to authenticated
  using (
    public.current_gym_role() in ('admin', 'reception')
    and exists (select 1 from public.pos_sales s where s.id = sale_id and public.can_access_branch(s.branch_id))
  );

drop policy if exists "Staff lee gastos por rol" on public.operating_expenses;
create policy "Staff lee gastos por rol"
  on public.operating_expenses for select to authenticated
  using (public.current_gym_role() in ('admin', 'reception') and public.can_access_branch(branch_id));
drop policy if exists "Staff registra gastos por rol" on public.operating_expenses;
create policy "Staff registra gastos por rol"
  on public.operating_expenses for insert to authenticated
  with check (
    auth.uid() = created_by
    and public.current_gym_role() in ('admin', 'reception')
    and public.can_access_branch(branch_id)
  );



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

  perform set_config('app.branch_reassign', 'on', true);
  insert into public.payments (
    user_id, plan_id, monto, metodo_pago, estado_pago, transaction_id, cashier_id, branch_id
  )
  values (
    p_user_id, p_plan_id, p_monto, p_metodo_pago, 'completado', p_transaction_id, auth.uid(),
    public.current_branch_id()
  )
  on conflict (transaction_id) do update
    set estado_pago = 'completado',
        plan_id = excluded.plan_id,
        monto = excluded.monto,
        metodo_pago = excluded.metodo_pago,
        cashier_id = excluded.cashier_id,
        branch_id = excluded.branch_id
    where payments.user_id = excluded.user_id;
  get diagnostics v_rows_updated = row_count;
  perform set_config('app.branch_reassign', 'off', true);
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
