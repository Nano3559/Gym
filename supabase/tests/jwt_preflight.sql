-- Preflight JWT obligatorio para la validación RLS BEFORE/AFTER.
--
-- Se ejecuta en una invocación psql independiente y contiene su propia
-- transacción. Los claims se establecen con set_config(..., true) dentro de esa
-- misma transacción; no se reutiliza ningún valor de otra conexión.
--
-- Si auth.uid(), auth.jwt() o current_gym_role() no coinciden con el payload del
-- JWT real emitido por GoTrue local, el archivo aborta con un diagnóstico
-- específico (JWT_CLAIMS_NOT_READ, JWT_*_MISMATCH o EXECUTE_MISSING) y no deben
-- interpretarse los resultados RLS posteriores.
--
-- Uso: psql "$DB_URL" -v ON_ERROR_STOP=1 \
--   -v claims_admin="$PAYLOAD_ADMIN" [...] -f supabase/tests/jwt_preflight.sql

begin;

\ir rls_jwt_helpers.sql

-- Evidencia del mecanismo real incluido en la imagen de Supabase local.
select pg_get_functiondef('auth.uid()'::regprocedure) as auth_uid_definition;
select pg_get_functiondef('auth.jwt()'::regprocedure) as auth_jwt_definition;

select public.rls_test_assert_prerequisites();

-- Admin.
set local role authenticated;
select public.rls_test_set_claims(:'claims_admin'::jsonb);
select public.rls_test_assert_identity(:'claims_admin'::jsonb, 'admin');
-- Controles negativos del propio preflight: discrepancias de rol, sub y email
-- deben detectarse. Si alguna pasa inadvertida, la validación se detiene.
select public.rls_test_assert_mismatch_detected(
  :'claims_admin'::jsonb, 'member', 'JWT_CURRENT_ROLE_MISMATCH'
);
select public.rls_test_assert_mismatch_detected(
  jsonb_set(:'claims_admin'::jsonb, '{sub}', '"00000000-0000-4000-8000-000000000000"'),
  'admin', 'JWT_UID_MISMATCH'
);
select public.rls_test_assert_mismatch_detected(
  jsonb_set(:'claims_admin'::jsonb, '{email}', '"wrong@example.invalid"'),
  'admin', 'JWT_EMAIL_MISMATCH'
);

-- Reception.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_reception'::jsonb);
select public.rls_test_assert_identity(:'claims_reception'::jsonb, 'reception');

-- Miembro con correo reservado de administración.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_member_admin'::jsonb);
select public.rls_test_assert_identity(:'claims_member_admin'::jsonb, 'member');

-- Miembro con correo reservado de recepción.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_member_reception'::jsonb);
select public.rls_test_assert_identity(:'claims_member_reception'::jsonb, 'member');

-- Rol disabled con correo no reservado.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_disabled'::jsonb);
select public.rls_test_assert_identity(:'claims_disabled'::jsonb, 'disabled');

-- Miembro con correo no reservado (control).
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_member_plain'::jsonb);
select public.rls_test_assert_identity(:'claims_member_plain'::jsonb, 'member');

reset role;
rollback;

select 'jwt_preflight_passed' as result;
