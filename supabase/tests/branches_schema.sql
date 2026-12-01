

begin;
insert into auth.users(id,email,raw_app_meta_data) values
('2b000000-0000-4000-8000-000000000001','br-admin@example.invalid','{"gym_role":"admin"}'),
('2b000000-0000-4000-8000-000000000002','br-recep-principal@example.invalid','{"gym_role":"reception"}'),
('2b000000-0000-4000-8000-000000000003','br-recep-sur@example.invalid','{"gym_role":"reception"}'),
('2b000000-0000-4000-8000-000000000004','br-entrenador-sur@example.invalid','{"gym_role":"trainer"}'),
('2b000000-0000-4000-8000-000000000005','br-socio@example.invalid','{}'),
('2b000000-0000-4000-8000-000000000006','br-recep-baja@example.invalid','{"gym_role":"reception"}');
insert into public.branches(id,codigo,nombre,zona_horaria) values ('2bb00000-0000-4000-8000-000000000001','sur','Sucursal Sur','America/La_Paz');
insert into public.staff_accounts(user_id,nombre,email,rol,branch_id) values
('2b000000-0000-4000-8000-000000000002','Recepción principal','br-recep-principal@example.invalid','reception',(select id from public.branches where es_principal)),
('2b000000-0000-4000-8000-000000000003','Recepción sur','br-recep-sur@example.invalid','reception','2bb00000-0000-4000-8000-000000000001'),
('2b000000-0000-4000-8000-000000000004','Entrenador sur','br-entrenador-sur@example.invalid','trainer','2bb00000-0000-4000-8000-000000000001');
insert into public.staff_accounts(user_id,nombre,email,rol,branch_id,activo) values
('2b000000-0000-4000-8000-000000000006','Recepción de baja','br-recep-baja@example.invalid','reception','2bb00000-0000-4000-8000-000000000001',false);
insert into public.pos_products(id,nombre,precio,stock) values ('2bc00000-0000-4000-8000-000000000001','Agua de prueba sucursales',5,100);
create function pg_temp.as_user(p_sub uuid, p_role text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', p_sub, 'app_metadata', jsonb_build_object('gym_role', p_role))::text, true) $$;


do $$ begin
  if (select count(*) from public.branches where es_principal) <> 1 then raise exception 'Debe haber exactamente una principal'; end if;
  if (select codigo from public.branches where es_principal) <> 'principal' then raise exception 'La principal debe llamarse principal'; end if;
  if public.main_branch_id() <> (select id from public.branches where es_principal) then raise exception 'main_branch_id incorrecto'; end if;
  begin insert into public.branches(codigo,nombre) values ('Mal Codigo','x'); raise exception 'Código inválido aceptado';
  exception when check_violation then null; end;
  begin insert into public.branches(codigo,nombre) values ('sur','duplicada'); raise exception 'Código duplicado aceptado';
  exception when unique_violation then null; end;
  begin insert into public.branches(codigo,nombre,zona_horaria) values ('norte','Norte','Marte/Olimpo'); raise exception 'Zona inválida aceptada';
  exception when raise_exception then if sqlerrm <> 'Zona horaria no válida' then raise; end if; end;
  begin insert into public.branches(codigo,nombre,es_principal) values ('segunda','Segunda principal',true); raise exception 'Dos principales aceptadas';
  exception when unique_violation then null; end;
  begin insert into public.branches(codigo,nombre,es_principal,activa) values ('inactiva-p','Inactiva principal',true,false); raise exception 'Principal inactiva aceptada';
  exception when check_violation or unique_violation then null; end;
  begin insert into public.branches(codigo,nombre,horario) values ('lista','Lista','[]'::jsonb); raise exception 'Horario no objeto aceptado';
  exception when check_violation then null; end;
end $$;


do $$ declare v_main uuid := (select id from public.branches where es_principal); begin
  begin delete from public.branches where id = v_main; raise exception 'Se eliminó la principal';
  exception when raise_exception then if sqlerrm <> 'No se puede eliminar la sucursal principal' then raise; end if; end;
  begin update public.branches set activa = false where id = v_main; raise exception 'Se desactivó la principal';
  exception when raise_exception then if sqlerrm not like 'La sucursal principal no puede desactivarse%' then raise; end if; end;
  begin update public.branches set es_principal = false where id = v_main; raise exception 'La principal dejó de serlo';
  exception when raise_exception then if sqlerrm not like 'La sucursal principal no puede desactivarse%' then raise; end if; end;
end $$;
set local role authenticated;
select pg_temp.as_user('2b000000-0000-4000-8000-000000000002','reception');
do $$ begin
  begin perform public.set_principal_branch('2bb00000-0000-4000-8000-000000000001'); raise exception 'Recepción cambió la principal';
  exception when raise_exception then if sqlerrm <> 'Solo administración puede cambiar la sucursal principal' then raise; end if; end;
end $$;
select pg_temp.as_user('2b000000-0000-4000-8000-000000000001','admin');
do $$ declare v_old uuid := (select id from public.branches where es_principal); begin
  perform public.set_principal_branch('2bb00000-0000-4000-8000-000000000001');
  if (select count(*) from public.branches where es_principal) <> 1 then raise exception 'Tras el cambio debe seguir habiendo una principal'; end if;
  if (select codigo from public.branches where es_principal) <> 'sur' then raise exception 'La nueva principal no es sur'; end if;
  perform public.set_principal_branch(v_old);
  if (select codigo from public.branches where es_principal) <> 'principal' then raise exception 'No se restauró la principal'; end if;
  update public.branches set activa = false where codigo = 'sur';
  begin perform public.set_principal_branch('2bb00000-0000-4000-8000-000000000001'); raise exception 'Principal inactiva aceptada';
  exception when raise_exception then if sqlerrm <> 'La sucursal no existe o está inactiva' then raise; end if; end;
  update public.branches set activa = true where codigo = 'sur';
end $$;


reset role; set local role authenticated;
select pg_temp.as_user('2b000000-0000-4000-8000-000000000005','member');
do $$ declare n int; begin
  if (select count(*) from public.branches) < 2 then raise exception 'Un socio debe ver las sucursales activas'; end if;
  begin insert into public.branches(codigo,nombre) values ('hack','Hack'); raise exception 'Socio creó una sucursal';
  exception when insufficient_privilege then null; end;
  update public.branches set nombre = 'Hackeada'; get diagnostics n = row_count;
  if n <> 0 then raise exception 'Socio modificó sucursales'; end if;
  delete from public.branches where codigo = 'sur'; get diagnostics n = row_count;
  if n <> 0 then raise exception 'Socio eliminó sucursales'; end if;
end $$;
reset role; update public.branches set activa = false where codigo = 'sur'; set local role authenticated;
select pg_temp.as_user('2b000000-0000-4000-8000-000000000005','member');
do $$ begin
  if exists (select 1 from public.branches where codigo = 'sur') then raise exception 'Un socio ve una sucursal inactiva'; end if;
end $$;
select pg_temp.as_user('2b000000-0000-4000-8000-000000000001','admin');
do $$ begin
  if not exists (select 1 from public.branches where codigo = 'sur') then raise exception 'Admin debe ver las inactivas'; end if;
  update public.branches set activa = true where codigo = 'sur';
  insert into public.branches(codigo,nombre) values ('creada-por-admin','Creada por admin');
  delete from public.branches where codigo = 'creada-por-admin';
end $$;
reset role; set local role anon;
do $$ begin
  begin perform 1 from public.branches; raise exception 'anon lee sucursales'; exception when insufficient_privilege then null; end;
  begin perform public.current_branch_id(); raise exception 'anon ejecuta current_branch_id'; exception when insufficient_privilege then null; end;
  begin perform public.main_branch_id(); raise exception 'anon ejecuta main_branch_id'; exception when insufficient_privilege then null; end;
  begin perform public.set_principal_branch(gen_random_uuid()); raise exception 'anon ejecuta set_principal_branch'; exception when insufficient_privilege then null; end;
end $$;
reset role;



set local role authenticated;
select pg_temp.as_user('2b000000-0000-4000-8000-000000000003','reception');
do $$ declare v_sur uuid := '2bb00000-0000-4000-8000-000000000001'; v_id uuid; v_sale public.pos_sales; begin
  if public.current_branch_id() <> v_sur then raise exception 'current_branch_id de recepción sur'; end if;
  insert into public.operating_expenses(concepto,categoria,monto) values ('Gasto sur','Insumos',10) returning id into v_id;
  if (select branch_id from public.operating_expenses where id = v_id) <> v_sur then raise exception 'Gasto no quedó en sur'; end if;
  insert into public.gym_attendance(user_id,estado) values ('2b000000-0000-4000-8000-000000000005','permitido') returning id into v_id;
  if (select branch_id from public.gym_attendance where id = v_id) <> v_sur then raise exception 'Asistencia no quedó en sur'; end if;
  insert into public.cash_register_sessions(staff_id,apertura_efectivo) values ('2b000000-0000-4000-8000-000000000003',50) returning id into v_id;
  if (select branch_id from public.cash_register_sessions where id = v_id) <> v_sur then raise exception 'Caja no quedó en sur'; end if;
  v_sale := public.register_pos_sale('efectivo', '[{"product_id":"2bc00000-0000-4000-8000-000000000001","quantity":2}]'::jsonb);
  if (select branch_id from public.pos_sales where id = v_sale.id) <> v_sur then raise exception 'Venta no quedó en sur'; end if;
  
  begin insert into public.operating_expenses(concepto,categoria,monto,branch_id) values ('Gasto ajeno','Otros',1,(select id from public.branches where es_principal));
    raise exception 'Gasto en sucursal ajena aceptado';
  exception when insufficient_privilege then null; end;
  insert into public.operating_expenses(concepto,categoria,monto,branch_id) values ('Gasto explícito','Otros',1,v_sur) returning id into v_id;
  if (select branch_id from public.operating_expenses where id = v_id) <> v_sur then raise exception 'No se respetó la sucursal propia explícita'; end if;
  begin insert into public.operating_expenses(concepto,categoria,monto,branch_id) values ('Sin sucursal','Otros',1,gen_random_uuid()); raise exception 'Sucursal inexistente aceptada';
  exception when foreign_key_violation or insufficient_privilege then null; end;
end $$;
select pg_temp.as_user('2b000000-0000-4000-8000-000000000002','reception');
do $$ declare v_id uuid; begin
  insert into public.operating_expenses(concepto,categoria,monto) values ('Gasto principal','Insumos',10) returning id into v_id;
  if (select branch_id from public.operating_expenses where id = v_id) <> public.main_branch_id() then raise exception 'Recepción principal no registra en la principal'; end if;
end $$;
select pg_temp.as_user('2b000000-0000-4000-8000-000000000001','admin');
do $$ declare v_id uuid; begin
  insert into public.operating_expenses(concepto,categoria,monto) values ('Gasto admin','Otros',10) returning id into v_id;
  if (select branch_id from public.operating_expenses where id = v_id) <> public.main_branch_id() then raise exception 'Admin sin sucursal explícita debe ir a la principal'; end if;
  insert into public.operating_expenses(concepto,categoria,monto,branch_id) values ('Gasto admin sur','Otros',10,'2bb00000-0000-4000-8000-000000000001') returning id into v_id;
  if (select branch_id from public.operating_expenses where id = v_id) <> '2bb00000-0000-4000-8000-000000000001' then raise exception 'Admin no pudo elegir sucursal'; end if;
end $$;
select pg_temp.as_user('2b000000-0000-4000-8000-000000000005','member');
do $$ declare v_id uuid; begin
  insert into public.payments(user_id,plan_id,monto,metodo_pago,estado_pago,transaction_id)
  values ('2b000000-0000-4000-8000-000000000005',(select id from public.plans where codigo='basico'),180,'qr','pendiente','br-pay-1') returning id into v_id;
  if (select branch_id from public.payments where id = v_id) <> public.main_branch_id() then raise exception 'Pago de cliente debe ir a la principal'; end if;
end $$;
select pg_temp.as_user('2b000000-0000-4000-8000-000000000006','reception');
do $$ begin
  if public.current_branch_id() <> public.main_branch_id() then raise exception 'Personal de baja no debe usar su sucursal'; end if;
end $$;
reset role;


do $$ declare v_pay uuid; v_sur uuid := '2bb00000-0000-4000-8000-000000000001'; begin
  select id into v_pay from public.payments where transaction_id = 'br-pay-1';
  begin update public.payments set branch_id = v_sur where id = v_pay; raise exception 'Se movió un pago de sucursal';
  exception when raise_exception then if sqlerrm not like 'La sucursal de un registro no se puede cambiar%' then raise; end if; end;
  begin update public.pos_sales set branch_id = (select id from public.branches where es_principal) where branch_id = v_sur; 
        if exists (select 1 from public.pos_sales where branch_id = v_sur) then null; end if;
  exception when raise_exception then if sqlerrm not like 'La sucursal de un registro no se puede cambiar%' then raise; end if; end;
  update public.payments set monto = 181 where id = v_pay;  
  perform set_config('app.branch_reassign', 'on', true);
  update public.payments set branch_id = v_sur where id = v_pay;
  if (select branch_id from public.payments where id = v_pay) <> v_sur then raise exception 'La corrección autorizada no funcionó'; end if;
  perform set_config('app.branch_reassign', 'off', true);
  begin update public.payments set branch_id = public.main_branch_id() where id = v_pay; raise exception 'Cambio sin autorización tras cerrar el permiso';
  exception when raise_exception then if sqlerrm not like 'La sucursal de un registro no se puede cambiar%' then raise; end if; end;
end $$;


do $$ begin
  begin delete from public.branches where id = '2bb00000-0000-4000-8000-000000000001'; raise exception 'Se eliminó una sucursal con datos';
  exception when foreign_key_violation then null; end;
  insert into public.branches(codigo,nombre) values ('vacia','Vacía');
  delete from public.branches where codigo = 'vacia';
end $$;


do $$ declare v_main uuid := public.main_branch_id(); v_sur uuid := '2bb00000-0000-4000-8000-000000000001'; begin
  insert into public.classes(branch_id,nombre,fecha,hora_inicio,capacidad,entrenador) values (v_main,'Prueba única',current_date+400,'07:00',10,'A');
  insert into public.classes(branch_id,nombre,fecha,hora_inicio,capacidad,entrenador) values (v_sur,'Prueba única',current_date+400,'07:00',10,'B');
  begin insert into public.classes(branch_id,nombre,fecha,hora_inicio,capacidad,entrenador) values (v_main,'Prueba única',current_date+400,'07:00',10,'C'); raise exception 'Clase duplicada en la misma sucursal';
  exception when unique_violation then null; end;
  if (select count(*) from pg_constraint where conrelid = 'public.classes'::regclass and contype = 'u') <> 1 then raise exception 'Debe quedar una sola restricción única en classes'; end if;
end $$;


set local role authenticated;
select pg_temp.as_user('2b000000-0000-4000-8000-000000000001','admin');
do $$ begin
  begin perform public.generar_clases(1); raise exception 'authenticated ejecuta generar_clases'; exception when insufficient_privilege then null; end;
end $$;
reset role; set local role anon;
do $$ begin
  begin perform public.generar_clases(1); raise exception 'anon ejecuta generar_clases'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ declare v_sur uuid := '2bb00000-0000-4000-8000-000000000001'; n int; v_antes int; begin
  begin perform public.generar_clases(0); raise exception 'Aceptó 0 semanas'; exception when raise_exception then if sqlerrm <> 'Las semanas deben estar entre 1 y 26' then raise; end if; end;
  begin perform public.generar_clases(27); raise exception 'Aceptó 27 semanas'; exception when raise_exception then if sqlerrm <> 'Las semanas deben estar entre 1 y 26' then raise; end if; end;
  begin perform public.generar_clases(null); raise exception 'Aceptó null'; exception when raise_exception then if sqlerrm <> 'Las semanas deben estar entre 1 y 26' then raise; end if; end;
  begin perform public.generar_clases(1, gen_random_uuid()); raise exception 'Aceptó sucursal inexistente'; exception when raise_exception then if sqlerrm <> 'La sucursal no existe o está inactiva' then raise; end if; end;
  update public.branches set activa = false where id = v_sur;
  begin perform public.generar_clases(1, v_sur); raise exception 'Aceptó sucursal inactiva'; exception when raise_exception then if sqlerrm <> 'La sucursal no existe o está inactiva' then raise; end if; end;
  update public.branches set activa = true where id = v_sur;

  
  if public.generar_clases(6) <> 0 then raise exception 'La principal ya tenía 6 semanas: no debía insertar'; end if;
  if exists (select 1 from public.classes where branch_id = public.main_branch_id() and entrenador = 'Por asignar') then raise exception 'La principal conserva sus entrenadores'; end if;

  
  n := public.generar_clases(2, v_sur);
  if n < 8 then raise exception 'La sucursal sur no recibió clases (%)', n; end if;
  if exists (select 1 from public.classes where branch_id = v_sur and nombre <> 'Prueba única' and entrenador <> 'Por asignar') then raise exception 'Entrenadores de la principal aparecen en sur'; end if;
  if public.generar_clases(2, v_sur) <> 0 then raise exception 'Segunda ejecución duplicó clases'; end if;
  select count(*) into v_antes from public.classes where branch_id = public.main_branch_id();
  perform public.generar_clases(2, v_sur);
  if (select count(*) from public.classes where branch_id = public.main_branch_id()) <> v_antes then raise exception 'Generar en sur alteró la principal'; end if;
end $$;


do $$ begin
  insert into auth.users(id,email) values ('2b000000-0000-4000-8000-000000000007','br-nuevo@example.invalid');
  insert into public.staff_accounts(user_id,nombre,email,rol) values ('2b000000-0000-4000-8000-000000000007','Nuevo','br-nuevo@example.invalid','trainer');
  if (select branch_id from public.staff_accounts where user_id = '2b000000-0000-4000-8000-000000000007') <> public.main_branch_id() then raise exception 'Personal nuevo sin sucursal debe ir a la principal'; end if;
  begin update public.staff_accounts set branch_id = gen_random_uuid() where user_id = '2b000000-0000-4000-8000-000000000007'; raise exception 'Sucursal inexistente aceptada en personal';
  exception when foreign_key_violation then null; end;
end $$;


do $$ begin
  update public.gym_settings set telefono = '+591 71111111', direccion = repeat('x', 500), horario = '{"lunes":"06:00"}'::jsonb;
  if (select telefono from public.branches where es_principal) <> '+591 71111111' then raise exception 'Teléfono no sincronizado'; end if;
  if length((select direccion from public.branches where es_principal)) <> 300 then raise exception 'Dirección larga debe truncarse sin fallar'; end if;
  if (select horario ->> 'lunes' from public.branches where es_principal) <> '06:00' then raise exception 'Horario no sincronizado'; end if;
  update public.gym_settings set horario = '[1,2]'::jsonb;
  if (select horario from public.branches where es_principal) <> '{}'::jsonb then raise exception 'Horario no objeto debe quedar vacío sin fallar'; end if;
  if (select count(*) from public.branches where es_principal and telefono <> '') <> 1 then raise exception 'La sincronización solo debe tocar la principal'; end if;
  if exists (select 1 from public.branches where not es_principal and direccion like 'xxx%') then raise exception 'La sincronización tocó otra sucursal'; end if;
end $$;


do $$ begin
  
  insert into public.branches(codigo,nombre,updated_at) values ('vieja','Vieja','2000-01-01');
  update public.branches set nombre = 'Vieja renombrada' where codigo = 'vieja';
  if (select updated_at from public.branches where codigo = 'vieja') < now() - interval '1 minute' then raise exception 'updated_at no avanzó'; end if;
  if has_function_privilege('anon','public.current_branch_id()','execute') or has_function_privilege('anon','public.main_branch_id()','execute')
     or has_function_privilege('anon','public.set_principal_branch(uuid)','execute') or has_function_privilege('anon','public.generar_clases(integer,uuid)','execute')
     or has_function_privilege('authenticated','public.generar_clases(integer,uuid)','execute') then raise exception 'Permisos de ejecución demasiado abiertos'; end if;
  if not has_function_privilege('authenticated','public.current_branch_id()','execute') then raise exception 'authenticated necesita current_branch_id para los DEFAULT'; end if;
  if not has_function_privilege('service_role','public.generar_clases(integer,uuid)','execute') then raise exception 'service_role debe poder generar clases'; end if;
end $$;
rollback;
select 'OK: modelo de sucursales' as result;
