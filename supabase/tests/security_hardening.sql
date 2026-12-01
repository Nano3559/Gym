

begin;
insert into auth.users(id,email,raw_app_meta_data) values
('29000000-0000-4000-8000-000000000001','sec-recepcion@example.invalid','{"gym_role":"reception"}'),
('29000000-0000-4000-8000-000000000002','sec-socio@example.invalid','{}');
insert into public.staff_accounts(user_id,nombre,email,rol,activo) values
('29000000-0000-4000-8000-000000000001','Recepción de prueba','sec-recepcion@example.invalid','reception',true);
insert into public.plans(id,codigo,nombre,precio,duracion_dias) values
('29000000-0000-4000-8000-0000000000aa','sec-plan','Plan de prueba',300,30);
insert into public.profiles(id,nombre,apellido,telefono,email) values
('29000000-0000-4000-8000-000000000002','Socio','Prueba','000','sec-socio@example.invalid')
on conflict (id) do nothing;  


set local role authenticated;
select set_config('request.jwt.claims','{"sub":"29000000-0000-4000-8000-000000000002","app_metadata":{}}',true);
do $$ begin
  begin
    perform public.procesar_pago_exitoso('sec-socio-1','29000000-0000-4000-8000-000000000002',
      '29000000-0000-4000-8000-0000000000aa',300,'efectivo');
    raise exception 'FALLO: el socio activó su membresía';
  exception when raise_exception then
    if sqlerrm not like 'Solo recepción%' then raise; end if;
  end;
end $$;


do $$ begin
  begin
    insert into public.payments(user_id,plan_id,monto,metodo_pago,estado_pago,transaction_id)
    values ('29000000-0000-4000-8000-000000000002','29000000-0000-4000-8000-0000000000aa',300,'efectivo','completado','sec-falso-1');
    raise exception 'FALLO: se aceptó un pago completado del propio socio';
  exception when insufficient_privilege then null;
  end;
end $$;
insert into public.payments(user_id,plan_id,monto,metodo_pago,estado_pago,transaction_id)
values ('29000000-0000-4000-8000-000000000002','29000000-0000-4000-8000-0000000000aa',300,'efectivo','pendiente','sec-pend-1');


do $$ begin
  begin
    update public.profiles set plan_id='29000000-0000-4000-8000-0000000000aa'
     where id='29000000-0000-4000-8000-000000000002';
    if found then raise exception 'FALLO: el socio cambió su plan'; end if;
  exception when raise_exception then
    if sqlerrm not like 'Solo recepción%' and sqlerrm not like 'FALLO%' then raise; end if;
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
end $$;


reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"29000000-0000-4000-8000-000000000001","app_metadata":{"gym_role":"reception"}}',true);
do $$ begin
  begin
    perform public.procesar_pago_exitoso('sec-rec-bajo','29000000-0000-4000-8000-000000000002',
      '29000000-0000-4000-8000-0000000000aa',100,'efectivo');
    raise exception 'FALLO: se aceptó un monto menor al precio';
  exception when raise_exception then
    if sqlerrm not like 'El monto no cubre%' then raise; end if;
  end;
end $$;
do $$ begin
  perform public.procesar_pago_exitoso('sec-rec-ok','29000000-0000-4000-8000-000000000002',
    '29000000-0000-4000-8000-0000000000aa',300,'efectivo');
  if (select plan_id from public.profiles where id='29000000-0000-4000-8000-000000000002')
     is distinct from '29000000-0000-4000-8000-0000000000aa' then
    raise exception 'FALLO: recepción no asignó el plan tras el pago';
  end if;
end $$;


reset role;
update public.staff_accounts set activo=false where user_id='29000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"29000000-0000-4000-8000-000000000001","app_metadata":{"gym_role":"reception"}}',true);
do $$ begin
  if public.current_gym_role() <> 'disabled' then
    raise exception 'FALLO: personal desactivado conserva rol %', public.current_gym_role();
  end if;
  begin
    perform public.procesar_pago_exitoso('sec-desactivado','29000000-0000-4000-8000-000000000002',
      '29000000-0000-4000-8000-0000000000aa',300,'efectivo');
    raise exception 'FALLO: personal desactivado registró un pago';
  exception when raise_exception then
    if sqlerrm not like 'Solo recepción%' then raise; end if;
  end;
end $$;

rollback;
