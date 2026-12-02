


insert into auth.users(id,email,raw_app_meta_data) values
('2a000000-0000-4000-8000-000000000001','legacy-admin@example.invalid','{"gym_role":"admin"}'),
('2a000000-0000-4000-8000-000000000002','legacy-recepcion@example.invalid','{"gym_role":"reception"}'),
('2a000000-0000-4000-8000-000000000003','legacy-socio@example.invalid','{}');
insert into public.staff_accounts(user_id,nombre,email,rol) values
('2a000000-0000-4000-8000-000000000002','Recepción heredada','legacy-recepcion@example.invalid','reception');
insert into public.payments(id,user_id,plan_id,monto,metodo_pago,estado_pago,transaction_id) values
('2a100000-0000-4000-8000-000000000001','2a000000-0000-4000-8000-000000000003',(select id from public.plans where codigo='basico'),180,'efectivo','completado','legacy-pay-1');
insert into public.gym_attendance(id,user_id,staff_id,estado) values
('2a200000-0000-4000-8000-000000000001','2a000000-0000-4000-8000-000000000003','2a000000-0000-4000-8000-000000000002','permitido');
insert into public.cash_register_sessions(id,staff_id,apertura_efectivo) values
('2a300000-0000-4000-8000-000000000001','2a000000-0000-4000-8000-000000000002',100);
insert into public.pos_sales(id,cashier_id,metodo_pago,total) values
('2a400000-0000-4000-8000-000000000001','2a000000-0000-4000-8000-000000000002','efectivo',15);
insert into public.operating_expenses(id,created_by,concepto,categoria,monto) values
('2a500000-0000-4000-8000-000000000001','2a000000-0000-4000-8000-000000000002','Gasto heredado','Insumos',40);
update public.gym_settings set telefono='+591 70000000', correo='contacto@example.invalid', direccion='Av. Heredada 123',
  horario='{"lunes":"06:00–22:00","domingo":"Cerrado"}'::jsonb;
select 'Fixture heredado cargado' as result;
