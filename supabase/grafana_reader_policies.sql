-- Políticas RLS específicas para el datasource de Grafana.
-- Sin estas políticas, grafana_reader ve 0 filas en las tablas operativas
-- porque las políticas existentes exigen un usuario autenticado.
-- No afectan a socios ni a personal: solo se aplican a grafana_reader.
-- Ejecutar con:
--   supabase db query --remote --yes --file supabase/grafana_reader_policies.sql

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
