

begin;
insert into auth.users(id,email) values
('19000000-0000-4000-8000-000000000001','shadow-a@example.invalid'),
('19000000-0000-4000-8000-000000000002','shadow-b@example.invalid');
insert into public.progress_profiles(user_id,height_cm,activity_level,formula_sex,timezone) values('19000000-0000-4000-8000-000000000001',170,'light','female','UTC'),('19000000-0000-4000-8000-000000000002',170,'light','female','UTC');
create function pg_temp.rec(p_asof date,p_point numeric default 80) returns jsonb language sql as $$
  select jsonb_build_object('version','shadow-v1','asOf',p_asof,'timezone','UTC',
    'incumbent',jsonb_build_object('projected',p_point,'targetDay',p_asof+7),
    'constant',jsonb_build_object('anchor',80),
    'candidate',jsonb_build_object('horizons',jsonb_build_array(
      jsonb_build_object('days',7,'targetDay',p_asof+7,'point',p_point,'lo',p_point-1,'hi',p_point+1),
      jsonb_build_object('days',28,'targetDay',p_asof+28,'point',p_point,'lo',p_point-2,'hi',p_point+2),
      jsonb_build_object('days',84,'targetDay',p_asof+84,'point',p_point,'lo',p_point-3,'hi',p_point+3))))
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','19000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"19000000-0000-4000-8000-000000000001"}',true);
do $$ declare y date:=(now() at time zone 'UTC')::date-1; id1 uuid; id2 uuid; op uuid:=gen_random_uuid(); bad jsonb; n int; begin
  id1:=public.save_shadow_forecast(pg_temp.rec(y),op);
  id2:=public.save_shadow_forecast(pg_temp.rec(y),op);
  if id1<>id2 then raise exception 'Operación no idempotente'; end if;
  
  begin insert into public.progress_shadow_forecasts(user_id,as_of,timezone,method_version,operation_id,record) values(auth.uid(),y-30,'UTC','shadow-v1',gen_random_uuid(),'{}');
    raise exception 'Escritura directa permitida'; exception when insufficient_privilege then null; end;
  begin update public.progress_shadow_forecasts set record='{}'; raise exception 'Update permitido'; exception when insufficient_privilege then null; end;
  begin delete from public.progress_shadow_forecasts; raise exception 'Delete permitido'; exception when insufficient_privilege then null; end;
  
  begin perform public.save_shadow_forecast(pg_temp.rec(y),gen_random_uuid()); raise exception 'Duplicado de día permitido';
  exception when unique_violation or raise_exception then if sqlerrm like 'Duplicado%' then raise; end if; end;
  
  begin perform public.save_shadow_forecast(pg_temp.rec(y-3),gen_random_uuid()); raise exception 'Corte antiguo permitido';
  exception when raise_exception then if sqlerrm<>'La emisión debe corresponder a ayer' then raise; end if; end;
  
  bad:=jsonb_set(pg_temp.rec(y),'{candidate,horizons,1,lo}','99');
  begin perform public.save_shadow_forecast(bad,gen_random_uuid()); raise exception 'Intervalo invertido permitido';
  exception when raise_exception then if sqlerrm not in ('Valores fuera de los límites del método','La emisión debe corresponder a ayer','Espera siete días entre emisiones') then raise; end if; end;
  bad:=jsonb_set(pg_temp.rec(y),'{candidate,horizons,2,days}','83');
  begin perform public.save_shadow_forecast(bad,gen_random_uuid()); raise exception 'Horizonte alterado permitido';
  exception when raise_exception then if sqlerrm not in ('Valores fuera de los límites del método','Espera siete días entre emisiones') then raise; end if; end;
  begin perform public.save_shadow_forecast('{"version":"x"}',gen_random_uuid()); raise exception 'Versión ajena permitida';
  exception when raise_exception then if sqlerrm not in ('Registro no válido','Zona horaria no válida','La emisión debe corresponder a ayer') then raise; end if; end;
  select count(*) into n from jsonb_array_elements(public.get_shadow_forecasts('UTC'));
  if n<>1 then raise exception 'Historial propio incorrecto: %',n; end if;
end $$;

select set_config('request.jwt.claim.sub','19000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"19000000-0000-4000-8000-000000000002"}',true);
do $$ declare n int; begin
  select count(*) into n from public.progress_shadow_forecasts; if n<>0 then raise exception 'Fila ajena visible'; end if;
  select count(*) into n from jsonb_array_elements(public.get_shadow_forecasts('UTC')); if n<>0 then raise exception 'Historial ajeno visible'; end if;
end $$;

reset role;
update public.progress_profiles set estimates_paused=true where user_id='19000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
  begin perform public.save_shadow_forecast(pg_temp.rec((now() at time zone 'UTC')::date-1),gen_random_uuid()); raise exception 'Guardó con estimaciones suspendidas';
  exception when raise_exception then if sqlerrm<>'Estimaciones suspendidas' then raise; end if; end;
end $$;

reset role; set local role anon;
do $$ begin
  begin perform public.save_shadow_forecast('{}',gen_random_uuid()); raise exception 'anon ejecuta'; exception when insufficient_privilege then null; end;
  begin perform public.get_shadow_forecasts('UTC'); raise exception 'anon lee'; exception when insufficient_privilege then null; end;
end $$;
rollback;
select 'OK: modo sombra SQL' as result;
