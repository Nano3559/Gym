-- Helpers compartidos para la validación RLS BEFORE/AFTER.
--
-- Este archivo se incluye con \ir desde jwt_preflight.sql y desde los dos
-- escenarios. Debe incluirse dentro de una transacción activa: los objetos se
-- eliminan con el ROLLBACK final y los claims son locales a esa transacción.
--
-- Todas las funciones son SECURITY INVOKER. Ninguna debe convertirse en
-- SECURITY DEFINER: su propietario es postgres y eso elevaría las operaciones
-- evaluadas, eludiendo RLS y invalidando la prueba.

-- Extrae el subject de un payload JWT suministrado por psql.
create or replace function public.rls_test_sub(p_claims jsonb)
returns uuid
language sql
immutable
security invoker
set search_path = ''
as $$
  select (p_claims ->> 'sub')::uuid;
$$;

-- Comprueba que las tablas existen, que RLS sigue habilitado y que el rol
-- authenticated tiene los GRANT de tabla/función esperados. Así un 42501
-- posterior no se confunde con una falta de permiso de tabla.
create or replace function public.rls_test_assert_prerequisites()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_table text;
begin
  foreach v_table in array array['pos_products', 'pos_sales', 'pos_sale_items', 'operating_expenses'] loop
    if to_regclass('public.' || v_table) is null then
      raise exception 'FIXTURE_MISSING: no existe public.%', v_table;
    end if;
    if not exists (
      select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = v_table
        and c.relrowsecurity
    ) then
      raise exception 'RLS_DISABLED: RLS no está habilitado en public.%', v_table;
    end if;
  end loop;

  if not has_table_privilege('authenticated', 'public.pos_products', 'SELECT')
     or not has_table_privilege('authenticated', 'public.pos_products', 'INSERT')
     or not has_table_privilege('authenticated', 'public.pos_products', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.pos_products', 'DELETE') then
    raise exception 'GRANT_MISSING: authenticated debe tener SELECT, INSERT, UPDATE y DELETE en pos_products';
  end if;
  if not has_table_privilege('authenticated', 'public.pos_sales', 'SELECT') then
    raise exception 'GRANT_MISSING: authenticated debe tener SELECT en pos_sales';
  end if;
  if not has_table_privilege('authenticated', 'public.pos_sale_items', 'SELECT') then
    raise exception 'GRANT_MISSING: authenticated debe tener SELECT en pos_sale_items';
  end if;
  if not has_table_privilege('authenticated', 'public.operating_expenses', 'SELECT')
     or not has_table_privilege('authenticated', 'public.operating_expenses', 'INSERT') then
    raise exception 'GRANT_MISSING: authenticated debe tener SELECT e INSERT en operating_expenses';
  end if;
  if to_regprocedure('public.current_gym_role()') is null
     or to_regprocedure('auth.uid()') is null
     or to_regprocedure('auth.jwt()') is null then
    raise exception 'JWT_FUNCTION_MISSING: falta current_gym_role(), auth.uid() o auth.jwt()';
  end if;
  if not has_function_privilege('authenticated', 'public.current_gym_role()', 'EXECUTE') then
    raise exception 'EXECUTE_MISSING: authenticated no puede ejecutar current_gym_role()';
  end if;
  if not has_function_privilege('authenticated', 'auth.uid()', 'EXECUTE') then
    raise exception 'EXECUTE_MISSING: authenticated no puede ejecutar auth.uid()';
  end if;
  if not has_function_privilege('authenticated', 'auth.jwt()', 'EXECUTE') then
    raise exception 'EXECUTE_MISSING: authenticated no puede ejecutar auth.jwt()';
  end if;

  raise notice 'PREREQUISITES_OK: RLS habilitado y GRANT de authenticated verificados';
end;
$$;

-- Establece el payload completo del JWT real en la GUC que PostgREST utiliza.
-- El tercer argumento true hace que ambos valores sean locales a la transacción.
-- request.jwt.claim.sub se configura además por compatibilidad con la variante
-- de auth.uid() que consulta primero el claim individual.
create or replace function public.rls_test_set_claims(p_claims jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_claims is null
     or p_claims ->> 'sub' is null
     or p_claims ->> 'email' is null
     or p_claims -> 'app_metadata' ->> 'gym_role' is null then
    raise exception 'JWT_SETUP_FAILED: payload incompleto; se requieren sub, email y app_metadata.gym_role';
  end if;

  perform set_config('request.jwt.claims', p_claims::text, true);
  perform set_config('request.jwt.claim.sub', p_claims ->> 'sub', true);
end;
$$;

-- Verifica la identidad completa antes de interpretar cualquier resultado RLS.
create or replace function public.rls_test_assert_identity(
  p_claims jsonb,
  p_expected_role text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_jwt jsonb;
  v_uid uuid;
  v_email text;
  v_gym_role text;
  v_current_role text;
begin
  -- Un JWT vacío o ausente indica que la GUC no fue interpretada. Los errores
  -- de conexión, SQL o EXECUTE no se capturan ni se reclasifican aquí.
  select auth.jwt() into v_jwt;
  if v_jwt is null or v_jwt = '{}'::jsonb then
    raise exception 'JWT_CLAIMS_NOT_READ: auth.jwt() está vacío; request.jwt.claims no fue interpretado';
  end if;

  select auth.uid() into v_uid;
  if v_uid is distinct from (p_claims ->> 'sub')::uuid then
    raise exception 'JWT_UID_MISMATCH: esperado sub=%, obtenido uid=%',
      p_claims ->> 'sub', v_uid;
  end if;

  select v_jwt ->> 'email' into v_email;
  if lower(coalesce(v_email, '')) is distinct from lower(coalesce(p_claims ->> 'email', '')) then
    raise exception 'JWT_EMAIL_MISMATCH: esperado email=%, obtenido email=%',
      p_claims ->> 'email', v_email;
  end if;

  select v_jwt -> 'app_metadata' ->> 'gym_role' into v_gym_role;
  if v_gym_role is distinct from p_claims -> 'app_metadata' ->> 'gym_role' then
    raise exception 'JWT_APP_METADATA_ROLE_MISMATCH: esperado gym_role=%, obtenido gym_role=%',
      p_claims -> 'app_metadata' ->> 'gym_role', v_gym_role;
  end if;

  select public.current_gym_role() into v_current_role;
  if v_current_role is distinct from p_expected_role then
    raise exception 'JWT_CURRENT_ROLE_MISMATCH: esperado rol=%, obtenido current_gym_role=%',
      p_expected_role, v_current_role;
  end if;

  raise notice 'JWT_ASSERT_OK: uid=%, email=%, gym_role=%, current_gym_role=%',
    v_uid, v_email, v_gym_role, v_current_role;
end;
$$;

-- Autocomprobación del preflight: una discrepancia deliberada debe producir
-- exactamente el código de diagnóstico esperado. Ningún otro error cuenta como
-- control superado.
create or replace function public.rls_test_assert_mismatch_detected(
  p_claims jsonb,
  p_wrong_role text,
  p_expected_code text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  begin
    perform public.rls_test_assert_identity(p_claims, p_wrong_role);
  exception when others then
    if sqlerrm like p_expected_code || ':%' then
      raise notice 'JWT_SELFTEST_OK: discrepancia detectada con %', p_expected_code;
      return;
    end if;
    raise exception 'JWT_SELFTEST_FAILED: se esperaba % y se obtuvo sqlstate=%; %',
      p_expected_code, sqlstate, sqlerrm;
  end;

  raise exception 'JWT_SELFTEST_FAILED: una discrepancia deliberada no produjo %', p_expected_code;
end;
$$;

-- SELECT: RLS filtra filas sin lanzar una excepción; se compara el conteo.
create or replace function public.rls_test_assert_visible(
  p_label text,
  p_expected integer,
  p_query text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_found integer;
begin
  execute format('select count(*) from (%s) as rls_test_rows', p_query) into v_found;
  if v_found <> p_expected then
    raise exception 'RLS_ASSERT_FAILED: %: se esperaban % filas, se obtuvieron %',
      p_label, p_expected, v_found;
  end if;
  raise notice 'RLS_ASSERT_OK: %: % filas', p_label, v_found;
end;
$$;

-- Operación que debe ser permitida. Cualquier error se clasifica como fallo de
-- la aserción; no se convierte en una denegación esperada.
create or replace function public.rls_test_assert_allowed(
  p_label text,
  p_sql text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise exception 'RLS_ASSERT_FAILED: %: se esperaba operación permitida; sqlstate=%; %',
      p_label, sqlstate, sqlerrm;
  end;
  raise notice 'RLS_ASSERT_OK: %: operación permitida', p_label;
end;
$$;

-- INSERT denegado por WITH CHECK: solo se acepta 42501 acompañado del mensaje
-- específico de RLS. Un "permission denied" por GRANT no cuenta como éxito.
create or replace function public.rls_test_assert_rls_blocked(
  p_label text,
  p_sql text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_sqlstate text;
  v_message text;
  v_blocked boolean := false;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics
      v_sqlstate = returned_sqlstate,
      v_message = message_text;

    if v_sqlstate <> '42501' then
      raise exception 'RLS_ASSERT_FAILED: %: error inesperado (sqlstate=%): %',
        p_label, v_sqlstate, v_message;
    end if;
    if lower(v_message) not like '%row-level security%' then
      raise exception 'RLS_ASSERT_FAILED: %: 42501 no atribuible a RLS (posible GRANT): %',
        p_label, v_message;
    end if;
    v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'RLS_ASSERT_FAILED: %: se esperaba bloqueo RLS pero la operación fue permitida', p_label;
  end if;
  raise notice 'RLS_ASSERT_OK: %: bloqueado por RLS (42501)', p_label;
end;
$$;

-- UPDATE: RLS puede ocultar la fila mediante USING y terminar con cero filas
-- afectadas sin excepción. GET DIAGNOSTICS captura el ROW_COUNT real.
create or replace function public.rls_test_assert_updated_rows(
  p_label text,
  p_expected integer,
  p_sql text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_rows integer;
begin
  execute p_sql;
  get diagnostics v_rows = row_count;
  if v_rows <> p_expected then
    raise exception 'RLS_ASSERT_FAILED: %: se esperaban % filas afectadas, se obtuvieron %',
      p_label, p_expected, v_rows;
  end if;
  raise notice 'RLS_ASSERT_OK: %: % filas afectadas', p_label, v_rows;
end;
$$;

-- Los fixtures se comprueban como postgres antes de SET LOCAL ROLE. Así un
-- SELECT con cero filas bajo authenticated no puede deberse a una tabla vacía.
create or replace function public.rls_test_assert_fixture_count(
  p_label text,
  p_expected integer,
  p_query text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_found integer;
begin
  execute format('select count(*) from (%s) as rls_test_fixture_rows', p_query) into v_found;
  if v_found <> p_expected then
    raise exception 'FIXTURE_MISSING: %: se esperaban % filas, se obtuvieron %',
      p_label, p_expected, v_found;
  end if;
  raise notice 'FIXTURES_OK: %: % filas', p_label, v_found;
end;
$$;

-- Comprueba el estado estructural de las políticas en las cuatro tablas.
create or replace function public.rls_test_assert_policy_count(
  p_label text,
  p_expected integer,
  p_names text[]
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_found integer;
begin
  select count(*)
  into v_found
  from pg_policy p
  where p.polrelid in (
    'public.pos_products'::regclass,
    'public.pos_sales'::regclass,
    'public.pos_sale_items'::regclass,
    'public.operating_expenses'::regclass
  )
  and p.polname = any(p_names);

  if v_found <> p_expected then
    raise exception 'POLICY_STATE_UNEXPECTED: %: se esperaban % políticas, se encontraron %',
      p_label, p_expected, v_found;
  end if;
  raise notice 'POLICY_STATE_OK: %: % políticas', p_label, v_found;
end;
$$;
