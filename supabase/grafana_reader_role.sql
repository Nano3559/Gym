-- Rol de SOLO LECTURA para el datasource de Grafana.
-- Ejecutar en el SQL Editor de Supabase con una cuenta administradora.
-- IMPORTANTE: sustituir CAMBIAR_ESTA_CONTRASENA por una contraseña larga y única.
-- Nunca usar la service_role key ni credenciales de administrador aquí.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'grafana_reader') then
    create role grafana_reader login password 'CAMBIAR_ESTA_CONTRASENA';
  else
    alter role grafana_reader with password 'CAMBIAR_ESTA_CONTRASENA';
  end if;
end $$;

grant usage on schema public to grafana_reader;

-- Permisos a nivel de columna: el dashboard solo ve lo que necesita.
-- No se concede acceso a profiles, auth.users ni a datos personales.
grant select (estado) on public.memberships to grafana_reader;
grant select (plan_id, estado) on public.memberships to grafana_reader;
grant select (created_at, monto, estado_pago) on public.payments to grafana_reader;
grant select (id, nombre) on public.plans to grafana_reader;
grant select (created_at, total) on public.pos_sales to grafana_reader;
grant select (nombre, stock, stock_minimo, activo) on public.pos_products to grafana_reader;
grant select (fecha, estado) on public.gym_attendance to grafana_reader;
grant select (inicio, cierre, apertura_efectivo, efectivo_esperado, efectivo_declarado, diferencia)
  on public.cash_register_sessions to grafana_reader;

-- RLS: las políticas habituales exigen un usuario autenticado y, por tanto,
-- este rol vería 0 filas. Estas políticas son específicas para grafana_reader
-- y no modifican el acceso de socios ni de personal.
drop policy if exists grafana_reader_select_memberships on public.memberships;
create policy grafana_reader_select_memberships on public.memberships
  for select to grafana_reader using (true);

drop policy if exists grafana_reader_select_payments on public.payments;
create policy grafana_reader_select_payments on public.payments
  for select to grafana_reader using (true);

drop policy if exists grafana_reader_select_plans on public.plans;
create policy grafana_reader_select_plans on public.plans
  for select to grafana_reader using (true);

drop policy if exists grafana_reader_select_pos_sales on public.pos_sales;
create policy grafana_reader_select_pos_sales on public.pos_sales
  for select to grafana_reader using (true);

drop policy if exists grafana_reader_select_pos_products on public.pos_products;
create policy grafana_reader_select_pos_products on public.pos_products
  for select to grafana_reader using (true);

drop policy if exists grafana_reader_select_gym_attendance on public.gym_attendance;
create policy grafana_reader_select_gym_attendance on public.gym_attendance
  for select to grafana_reader using (true);

drop policy if exists grafana_reader_select_cash_register_sessions on public.cash_register_sessions;
create policy grafana_reader_select_cash_register_sessions on public.cash_register_sessions
  for select to grafana_reader using (true);
