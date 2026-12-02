





begin;

create table if not exists public.ai_usage_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_usage_user_time
  on public.ai_usage_events (user_id, created_at desc);
create index if not exists idx_ai_usage_time
  on public.ai_usage_events (created_at);

alter table public.ai_usage_events enable row level security;
revoke all on table public.ai_usage_events from public, anon, authenticated;

create or replace function public.consume_ai_quota(
  p_user_id uuid,
  p_per_minute integer,
  p_per_day integer,
  p_global_per_day integer
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_minute_count integer;
  v_day_count integer;
  v_global_count integer;
  v_oldest timestamptz;
begin
  if p_user_id is null or p_per_minute < 1 or p_per_day < 1 or p_global_per_day < 1 then
    raise exception 'Parámetros de cuota no válidos';
  end if;

  
  
  perform pg_advisory_xact_lock(hashtextextended('ai_quota:' || p_user_id::text, 0));

  
  delete from public.ai_usage_events
   where user_id = p_user_id
     and created_at < v_now - interval '1 day';

  select count(*) filter (where created_at >= v_now - interval '1 minute'),
         count(*),
         min(created_at) filter (where created_at >= v_now - interval '1 minute')
    into v_minute_count, v_day_count, v_oldest
    from public.ai_usage_events
   where user_id = p_user_id;

  if v_minute_count >= p_per_minute then
    return query select false,
      greatest(1, ceil(extract(epoch from (v_oldest + interval '1 minute' - v_now)))::integer);
    return;
  end if;

  if v_day_count >= p_per_day then
    select min(created_at) into v_oldest
      from public.ai_usage_events
     where user_id = p_user_id;
    return query select false,
      greatest(1, ceil(extract(epoch from (v_oldest + interval '1 day' - v_now)))::integer);
    return;
  end if;

  select count(*) into v_global_count
    from public.ai_usage_events
   where created_at >= v_now - interval '1 day';
  if v_global_count >= p_global_per_day then
    return query select false, 300;
    return;
  end if;

  insert into public.ai_usage_events (user_id, created_at) values (p_user_id, v_now);
  return query select true, 0;
end;
$$;

revoke all on function public.consume_ai_quota(uuid, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid, integer, integer, integer) to service_role;

commit;
