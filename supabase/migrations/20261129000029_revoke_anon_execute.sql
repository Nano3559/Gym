



begin;
do $$ declare r record; begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('save_progress_projection', 'save_shadow_forecast', 'get_shadow_forecasts', 'get_projection_data',
                         'get_balance_data', 'set_weight_goal', 'create_training_routine')
  loop
    execute format('revoke execute on function %s from anon', r.sig);
  end loop;
end $$;
commit;
