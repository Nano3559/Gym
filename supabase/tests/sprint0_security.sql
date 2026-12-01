

begin;
insert into auth.users(id,email,raw_app_meta_data) values
('19000000-0000-4000-8000-000000000001','sprint0-admin@example.invalid','{"gym_role":"admin"}'),
('19000000-0000-4000-8000-000000000002','sprint0-recepcion@example.invalid','{"gym_role":"reception"}'),
('19000000-0000-4000-8000-000000000003','sprint0-socio@example.invalid','{}');

insert into public.staff_accounts(user_id,nombre,email,rol,activo) values
('19000000-0000-4000-8000-000000000002','Recepción de prueba','sprint0-recepcion@example.invalid','reception',true);


do $$ begin
  if exists (select 1 from pg_policies where qual ilike '%ironforge%' or with_check ilike '%ironforge%') then
    raise exception 'Queda una política basada en correo';
  end if;
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosrc ilike '%ironforge.com%') then
    raise exception 'Queda una función basada en correo';
  end if;
end $$;


set local role authenticated;
select set_config('request.jwt.claims','{"sub":"19000000-0000-4000-8000-000000000003","email":"admin@ironforge.com","app_metadata":{}}',true);
do $$ begin
  if public.current_gym_role() <> 'member' then raise exception 'El correo concedió rol'; end if;
  begin
    perform public.register_pos_sale('efectivo','[{"product_id":"00000000-0000-4000-8000-000000000000","quantity":1}]'::jsonb);
    raise exception 'Venta aceptada sin rol';
  exception when raise_exception then if sqlerrm <> 'Solo recepción o administración puede registrar ventas' then raise; end if; end;
  if exists (select 1 from public.pos_products) then raise exception 'member lee el catálogo POS'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"19000000-0000-4000-8000-000000000002","email":"otro@example.invalid","app_metadata":{"gym_role":"reception"}}',true);
do $$ begin
  if public.current_gym_role() <> 'reception' then raise exception 'Rol reception no reconocido'; end if;
  begin
    perform public.register_pos_sale('efectivo','[]'::jsonb);
  exception when raise_exception then if sqlerrm <> 'La venta debe incluir al menos un producto' then raise; end if; end;
end $$;


select set_config('request.jwt.claims','{"sub":"19000000-0000-4000-8000-000000000003","app_metadata":{}}',true);
do $$ begin
  begin
    perform * from public.consume_ai_quota('19000000-0000-4000-8000-000000000003',5,60,2000);
    raise exception 'authenticated ejecutó consume_ai_quota';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.ai_usage_events;
    raise exception 'authenticated leyó ai_usage_events';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role service_role;
do $$ declare r record; i integer; begin
  for i in 1..3 loop
    select * into r from public.consume_ai_quota('19000000-0000-4000-8000-000000000001',3,60,2000);
    if not r.allowed then raise exception 'Uso % rechazado dentro del límite', i; end if;
  end loop;
  select * into r from public.consume_ai_quota('19000000-0000-4000-8000-000000000001',3,60,2000);
  if r.allowed or r.retry_after_seconds < 1 or r.retry_after_seconds > 60 then raise exception 'Límite por minuto no aplicado'; end if;
  
  select * into r from public.consume_ai_quota('19000000-0000-4000-8000-000000000002',3,60,2000);
  if not r.allowed then raise exception 'El límite no es por usuario'; end if;
  
  update public.ai_usage_events set created_at = now() - interval '2 minutes'
   where user_id = '19000000-0000-4000-8000-000000000001';
  select * into r from public.consume_ai_quota('19000000-0000-4000-8000-000000000001',3,3,2000);
  if r.allowed then raise exception 'Límite diario no aplicado'; end if;
  
  select * into r from public.consume_ai_quota('19000000-0000-4000-8000-000000000003',5,60,2);
  if r.allowed then raise exception 'Tope global no aplicado'; end if;
  
  update public.ai_usage_events set created_at = now() - interval '2 days'
   where user_id = '19000000-0000-4000-8000-000000000001';
  select * into r from public.consume_ai_quota('19000000-0000-4000-8000-000000000001',3,3,2000);
  if not r.allowed then raise exception 'Eventos antiguos siguen contando'; end if;
end $$;
rollback;
