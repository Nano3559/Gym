
do $$ declare v_main uuid := (select id from public.branches where es_principal); begin
  
  if (select count(*) from public.payments where branch_id <> v_main) > 0 then raise exception 'payments con sucursal distinta de la principal'; end if;
  if (select count(*) from public.gym_attendance where branch_id <> v_main) > 0 then raise exception 'gym_attendance con sucursal distinta de la principal'; end if;
  if (select count(*) from public.cash_register_sessions where branch_id <> v_main) > 0 then raise exception 'cash_register_sessions con sucursal distinta de la principal'; end if;
  if (select count(*) from public.pos_sales where branch_id <> v_main) > 0 then raise exception 'pos_sales con sucursal distinta de la principal'; end if;
  if (select count(*) from public.operating_expenses where branch_id <> v_main) > 0 then raise exception 'operating_expenses con sucursal distinta de la principal'; end if;
  if (select count(*) from public.classes where branch_id <> v_main) > 0 then raise exception 'classes con sucursal distinta de la principal'; end if;
  if (select count(*) from public.staff_accounts where branch_id <> v_main) > 0 then raise exception 'staff_accounts con sucursal distinta de la principal'; end if;

  
  if (select branch_id from public.payments where id = '2a100000-0000-4000-8000-000000000001') <> v_main
     or (select monto from public.payments where id = '2a100000-0000-4000-8000-000000000001') <> 180 then raise exception 'Pago heredado alterado'; end if;
  if (select count(*) from public.gym_attendance where id = '2a200000-0000-4000-8000-000000000001') <> 1
     or (select count(*) from public.cash_register_sessions where id = '2a300000-0000-4000-8000-000000000001') <> 1
     or (select total from public.pos_sales where id = '2a400000-0000-4000-8000-000000000001') <> 15
     or (select monto from public.operating_expenses where id = '2a500000-0000-4000-8000-000000000001') <> 40 then raise exception 'Registro heredado alterado o perdido'; end if;
  if (select count(*) from public.classes) < 100 then raise exception 'Se perdieron clases sembradas'; end if;

  
  if (select telefono from public.branches where es_principal) <> '+591 70000000'
     or (select correo from public.branches where es_principal) <> 'contacto@example.invalid'
     or (select direccion from public.branches where es_principal) <> 'Av. Heredada 123'
     or (select horario ->> 'domingo' from public.branches where es_principal) <> 'Cerrado' then raise exception 'La principal no heredó la configuración'; end if;
  if (select count(*) from public.branches) <> 1 then raise exception 'La migración debe crear exactamente una sucursal'; end if;
end $$;
select 'OK: actualización sin pérdida; todo lo heredado quedó en la sucursal principal' as result;
