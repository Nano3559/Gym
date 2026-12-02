

begin;
insert into auth.users(id,email,raw_app_meta_data) values
('39000000-0000-4000-8000-000000000001','br-admin@example.invalid','{"gym_role":"admin"}'),
('39000000-0000-4000-8000-000000000002','br-recep-norte@example.invalid','{"gym_role":"reception"}'),
('39000000-0000-4000-8000-000000000003','br-socio@example.invalid','{}');
insert into public.branches(codigo,nombre,es_principal) values ('norte','Sucursal norte',false);
insert into public.staff_accounts(user_id,nombre,email,rol,activo,branch_id) values
('39000000-0000-4000-8000-000000000002','Recepción norte','br-recep-norte@example.invalid','reception',true,
 (select id from public.branches where codigo='norte'));
insert into public.plans(id,codigo,nombre,precio,duracion_dias) values
('39000000-0000-4000-8000-0000000000aa','br-plan','Plan de prueba',300,30);
insert into public.profiles(id,nombre,apellido,telefono,email) values
('39000000-0000-4000-8000-000000000003','Socio','Prueba','000','br-socio@example.invalid')
on conflict (id) do nothing;


insert into public.payments(user_id,plan_id,monto,metodo_pago,estado_pago,transaction_id) values
('39000000-0000-4000-8000-000000000003','39000000-0000-4000-8000-0000000000aa',300,'efectivo','pendiente','br-p1');
insert into public.payments(user_id,plan_id,monto,metodo_pago,estado_pago,transaction_id,branch_id) values
('39000000-0000-4000-8000-000000000003','39000000-0000-4000-8000-0000000000aa',300,'efectivo','completado','br-p2',
 (select id from public.branches where codigo='norte'));
insert into public.cash_register_sessions(staff_id,apertura_efectivo,branch_id) values
('39000000-0000-4000-8000-000000000001',100,(select id from public.branches where es_principal)),
('39000000-0000-4000-8000-000000000002',100,(select id from public.branches where codigo='norte'));
insert into public.gym_attendance(user_id,staff_id,estado,branch_id) values
('39000000-0000-4000-8000-000000000003','39000000-0000-4000-8000-000000000001','permitido',(select id from public.branches where es_principal)),
('39000000-0000-4000-8000-000000000003','39000000-0000-4000-8000-000000000002','permitido',(select id from public.branches where codigo='norte'));
insert into public.pos_sales(cashier_id,metodo_pago,total,branch_id) values
('39000000-0000-4000-8000-000000000001','efectivo',10,(select id from public.branches where es_principal)),
('39000000-0000-4000-8000-000000000002','efectivo',10,(select id from public.branches where codigo='norte'));
insert into public.operating_expenses(concepto,categoria,monto,created_by,branch_id) values
('Luz principal','Servicios',50,'39000000-0000-4000-8000-000000000001',(select id from public.branches where es_principal)),
('Luz norte','Servicios',50,'39000000-0000-4000-8000-000000000002',(select id from public.branches where codigo='norte'));


set local role authenticated;
select set_config('request.jwt.claims','{"sub":"39000000-0000-4000-8000-000000000002","app_metadata":{"gym_role":"reception"}}',true);
do $$ declare v_norte uuid := (select id from public.branches where codigo='norte'); begin
  if (select count(*) from public.payments) <> 1 then raise exception 'FALLO pagos: norte ve %', (select count(*) from public.payments); end if;
  if (select count(*) from public.cash_register_sessions) <> 1 then raise exception 'FALLO cajas: norte ve %', (select count(*) from public.cash_register_sessions); end if;
  if (select count(*) from public.gym_attendance) <> 1 then raise exception 'FALLO asistencia: norte ve %', (select count(*) from public.gym_attendance); end if;
  if (select count(*) from public.pos_sales) <> 1 then raise exception 'FALLO POS: norte ve %', (select count(*) from public.pos_sales); end if;
  if (select count(*) from public.operating_expenses) <> 1 then raise exception 'FALLO gastos: norte ve %', (select count(*) from public.operating_expenses); end if;
end $$;


do $$ begin
  begin
    insert into public.gym_attendance(user_id,staff_id,estado,branch_id) values
      ('39000000-0000-4000-8000-000000000003','39000000-0000-4000-8000-000000000002','permitido',
       (select id from public.branches where es_principal));
    raise exception 'FALLO: norte registró asistencia en la principal';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.cash_register_sessions(staff_id,apertura_efectivo,branch_id) values
      ('39000000-0000-4000-8000-000000000002',100,(select id from public.branches where es_principal));
    raise exception 'FALLO: norte abrió caja en la principal';
  exception when insufficient_privilege then null;
  end;
end $$;
do $$ declare v_branch uuid; begin
  insert into public.gym_attendance(user_id,staff_id,estado)
    values ('39000000-0000-4000-8000-000000000003','39000000-0000-4000-8000-000000000002','permitido')
    returning branch_id into v_branch;
  if v_branch <> (select id from public.branches where codigo='norte') then
    raise exception 'FALLO: el registro nuevo de norte no quedó en norte';
  end if;
end $$;


reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"39000000-0000-4000-8000-000000000001","app_metadata":{"gym_role":"admin"}}',true);
do $$ begin
  if (select count(*) from public.payments) <> 2 then raise exception 'FALLO admin pagos: ve %', (select count(*) from public.payments); end if;
  if (select count(*) from public.cash_register_sessions) <> 2 then raise exception 'FALLO admin cajas'; end if;
  if (select count(*) from public.pos_sales) <> 2 then raise exception 'FALLO admin POS'; end if;
end $$;


reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"39000000-0000-4000-8000-000000000002","app_metadata":{"gym_role":"reception"}}',true);
do $$ begin
  perform public.procesar_pago_exitoso('br-p1','39000000-0000-4000-8000-000000000003',
    '39000000-0000-4000-8000-0000000000aa',300,'efectivo');
  if (select branch_id from public.payments where transaction_id='br-p1') is distinct from
     (select id from public.branches where codigo='norte') then
    raise exception 'FALLO: el pago confirmado por norte no quedó en norte';
  end if;
end $$;

rollback;
