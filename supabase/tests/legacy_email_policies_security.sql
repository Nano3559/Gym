-- Prueba de seguridad: políticas RLS heredadas por correo eliminadas.
--
-- Objetivo: verificar que el acceso a pos_products, pos_sales, pos_sale_items
-- y operating_expenses depende del rol funcional (current_gym_role() ->
-- app_metadata.gym_role) y NO del correo del JWT.
--
-- Requisitos: base de pruebas desechable con migraciones 1-30 aplicadas,
-- incluidas las tablas public.pos_products, public.pos_sales,
-- public.pos_sale_items y public.operating_expenses con RLS habilitado.
-- Todo se ejecuta dentro de una transacción que se revierte al final.
-- No tocar datos reales. No ejecutar en producción.
--
-- Uso: psql -v ON_ERROR_STOP=1 -f supabase/tests/legacy_email_policies_security.sql

-- ============================================================================
-- FASE A: Preparación con privilegios suficientes (antes de SET ROLE)
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Helper: configurar claims JWT para simular un usuario de Supabase Auth.
-- security invoker: se ejecuta con los privilegios del llamante.
-- Nota: asume que auth.jwt() lee de request.jwt.claim.*, que es el mecanismo
-- estándar de Supabase local. Si el entorno no expone los claims de esta
-- forma, current_gym_role() no podrá leer app_metadata.gym_role y las pruebas
-- de rol fallarían por configuración, no por RLS.
-- ---------------------------------------------------------------------------
create or replace function public.set_test_claims(
  p_sub uuid,
  p_email text,
  p_gym_role text
) returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', p_sub::text, true);
  perform set_config('request.jwt.claim.email', p_email, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.app_metadata',
                     jsonb_build_object('gym_role', p_gym_role)::text, true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Helper: verificar que un SELECT devuelve exactamente las filas esperadas.
-- RLS filtra filas (no lanza excepción), así que contamos.
-- ---------------------------------------------------------------------------
create or replace function public.assert_visible(
  p_label text,
  p_expected integer,
  p_query text
) returns void
language plpgsql
as $$
declare
  v_found integer;
begin
  execute format('select count(*) from (%s) as t', p_query) into v_found;
  if v_found <> p_expected then
    raise exception '%: se esperaban % filas, se obtuvieron %',
      p_label, p_expected, v_found;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Helper: verificar que una sentencia de escritura es bloqueada por RLS.
-- Solo aceptamos SQLSTATE 42501 (insufficient_privilege) como denegación RLS.
-- Errores de sintaxis, FK, CHECK u otros no se aceptan como prueba de RLS.
-- ---------------------------------------------------------------------------
create or replace function public.assert_blocked(
  p_label text,
  p_sql text
) returns void
language plpgsql
as $$
declare
  v_sqlstate text;
begin
  begin
    execute p_sql;
    raise exception '%: se esperaba denegación por RLS pero la operación se permitió',
      p_label;
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> '42501' then
      raise exception '%: error no es denegación RLS (sqlstate=%): %',
        p_label, v_sqlstate, sqlerrm;
    end if;
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Usuarios de prueba (ficticios, transacción revertida).
-- Emails únicos para evitar conflictos de constraint en auth.users.
-- El rol funcional se establece mediante app_metadata.gym_role.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-4111-8111-111111111101', 'admin-test@example.invalid',
   '{"gym_role":"admin"}', '{"nombre":"Admin Test"}'),
  ('11111111-1111-4111-8111-111111111102', 'recepcion-test@example.invalid',
   '{"gym_role":"reception"}', '{"nombre":"Recepcion Test"}'),
  ('11111111-1111-4111-8111-111111111103', 'member-admin-email@example.invalid',
   '{"gym_role":"member"}', '{"nombre":"Member con email admin simulado"}'),
  ('11111111-1111-4111-8111-111111111104', 'member-recepcion-email@example.invalid',
   '{"gym_role":"member"}', '{"nombre":"Member con email recepcion simulado"}'),
  ('11111111-1111-4111-8111-111111111105', 'disabled-test@example.invalid',
   '{"gym_role":"disabled"}', '{"nombre":"Usuario deshabilitado"}');

-- ---------------------------------------------------------------------------
-- Fixtures de prueba insertados con privilegios de preparación (antes de
-- SET ROLE authenticated). Cada fixture se identifica por su UUID para
-- poder verificarlo individualmente en las comprobaciones de lectura.
-- ---------------------------------------------------------------------------
insert into public.pos_products (id, nombre, costo_compra, precio, stock, stock_minimo, activo)
values
  ('22222222-2222-4222-8222-222222222201', 'Producto prueba admin', 10.00, 20.00, 100, 5, true),
  ('22222222-2222-4222-8222-222222222202', 'Producto prueba recepcion', 15.00, 25.00, 50, 3, true);

insert into public.pos_sales (id, cashier_id, metodo_pago, total)
values
  ('33333333-3333-4333-8333-333333333301', '11111111-1111-4111-8111-111111111101', 'efectivo', 100.00),
  ('33333333-3333-4333-8333-333333333302', '11111111-1111-4111-8111-111111111102', 'qr', 50.00);

insert into public.pos_sale_items (id, sale_id, product_id, product_name, unit_price, quantity, line_total)
values
  ('44444444-4444-4444-8444-444444444401', '33333333-3333-4333-8333-333333333301', '22222222-2222-4222-8222-222222222201', 'Producto prueba admin', 20.00, 1, 20.00),
  ('44444444-4444-4444-8444-444444444402', '33333333-3333-4333-8333-333333333302', '22222222-2222-4222-8222-222222222202', 'Producto prueba recepcion', 25.00, 2, 50.00);

insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by)
values
  ('55555555-5555-4555-8555-555555555501', 'Gasto prueba admin', 'Servicios', 'efectivo', 30.00, '11111111-1111-4111-8111-111111111101'),
  ('55555555-5555-4555-8555-555555555502', 'Gasto prueba recepcion', 'Insumos', 'efectivo', 20.00, '11111111-1111-4111-8111-111111111102');

-- ============================================================================
-- FASE B: Cambio a rol autenticado para comprobaciones RLS reales
-- ============================================================================
set role authenticated;

-- ---------------------------------------------------------------------------
-- Caso 1: Admin con rol real admin -> puede leer las 4 tablas.
-- ---------------------------------------------------------------------------
select public.set_test_claims(
  '11111111-1111-4111-8111-111111111101', 'admin@ironforge.com', 'admin');
select public.assert_visible('admin lee pos_products', 2,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.assert_visible('admin lee pos_sales', 2,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.assert_visible('admin lee pos_sale_items', 2,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.assert_visible('admin lee operating_expenses', 2,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');

-- Admin puede insertar gasto (rol admin permitido, auth.uid() = created_by).
insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by)
values ('66666666-6666-4666-8666-666666666601', 'Gasto admin nuevo', 'Servicios', 'efectivo', 40.00, '11111111-1111-4111-8111-111111111101');

-- ---------------------------------------------------------------------------
-- Caso 2: Recepción con rol real reception -> puede leer las 4 tablas.
-- ---------------------------------------------------------------------------
select public.set_test_claims(
  '11111111-1111-4111-8111-111111111102', 'recepcion@ironforge.com', 'reception');
select public.assert_visible('recepcion lee pos_products', 2,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.assert_visible('recepcion lee pos_sales', 2,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.assert_visible('recepcion lee pos_sale_items', 2,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.assert_visible('recepcion lee operating_expenses', 2,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');

-- Recepción puede insertar gasto (rol reception permitido, auth.uid() = created_by).
insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by)
values ('77777777-7777-4777-8777-777777777701', 'Gasto recepcion nuevo', 'Insumos', 'efectivo', 25.00, '11111111-1111-4111-8111-111111111102');

-- ---------------------------------------------------------------------------
-- Caso 2b: Admin con rol real admin -> puede gestionar productos POS (ALL).
-- La política legítima "Admin gestiona catálogo POS por rol" permite ALL.
-- Esta comprobación también detecta si la política fue eliminada accidentalmente.
-- ---------------------------------------------------------------------------
select public.set_test_claims(
  '11111111-1111-4111-8111-111111111101', 'admin@ironforge.com', 'admin');
insert into public.pos_products (id, nombre, costo_compra, precio, stock, stock_minimo, activo)
values ('88888888-8888-4888-8888-888888888801', 'Producto gestion por admin', 12.00, 22.00, 75, 2, true);

-- Admin puede actualizar el producto que acaba de crear.
update public.pos_products
set stock = 70
where id = '88888888-8888-4888-8888-888888888801';

-- ---------------------------------------------------------------------------
-- Caso 3: Member con email simulado de admin pero rol member ->
-- NO puede leer ni insertar (la política legacy por correo debería estar eliminada).
-- ---------------------------------------------------------------------------
select public.set_test_claims(
  '11111111-1111-4111-8111-111111111103', 'admin@ironforge.com', 'member');
select public.assert_visible('member+email-admin lee pos_products', 0,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.assert_visible('member+email-admin lee pos_sales', 0,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.assert_visible('member+email-admin lee pos_sale_items', 0,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.assert_visible('member+email-admin lee operating_expenses', 0,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');

select public.assert_blocked(
  'member+email-admin inserta operating_expenses',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''88888888-8888-4888-8888-888888888801'', ''Prueba miembro'', ''Otros'', ''efectivo'', 10.00, ''11111111-1111-4111-8111-111111111103'')');

-- Member con email simulado admin NO puede gestionar productos POS (ALL).
-- Si la política legacy "Admin gestiona productos POS" por correo siguiera activa,
-- este miembro podría escribir. El test fallaría.
select public.assert_blocked(
  'member+email-admin gestiona pos_products (ALL)',
  'insert into public.pos_products (id, nombre, costo_compra, precio, stock, stock_minimo, activo) values (''99999999-9999-4999-8999-999999999901'', ''Producto miembro'', 5.00, 10.00, 10, 1, true)');

-- ---------------------------------------------------------------------------
-- Caso 4: Member con email simulado de recepcion pero rol member ->
-- NO puede leer ni insertar.
-- ---------------------------------------------------------------------------
select public.set_test_claims(
  '11111111-1111-4111-8111-111111111104', 'recepcion@ironforge.com', 'member');
select public.assert_visible('member+email-recepcion lee pos_products', 0,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.assert_visible('member+email-recepcion lee pos_sales', 0,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.assert_visible('member+email-recepcion lee pos_sale_items', 0,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.assert_visible('member+email-recepcion lee operating_expenses', 0,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');

select public.assert_blocked(
  'member+email-recepcion inserta operating_expenses',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''99999999-9999-4999-8999-999999999901'', ''Prueba miembro 2'', ''Otros'', ''efectivo'', 10.00, ''11111111-1111-4111-8111-111111111104'')');

-- ---------------------------------------------------------------------------
-- Caso 5: Usuario deshabilitado (rol disabled) -> NO puede leer ni insertar.
-- ---------------------------------------------------------------------------
select public.set_test_claims(
  '11111111-1111-4111-8111-111111111105', 'disabled@ironforge.com', 'disabled');
select public.assert_visible('deshabilitado lee pos_products', 0,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.assert_visible('deshabilitado lee pos_sales', 0,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.assert_visible('deshabilitado lee pos_sale_items', 0,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.assert_visible('deshabilitado lee operating_expenses', 0,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');

select public.assert_blocked(
  'deshabilitado inserta operating_expenses',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'', ''Prueba deshabilitado'', ''Otros'', ''efectivo'', 10.00, ''11111111-1111-4111-8111-111111111105'')');

-- ---------------------------------------------------------------------------
-- Caso 6: Usuario sin sesión válida (rol anon) -> NO puede leer ni insertar.
--
-- Nota: `anon` no tiene GRANT SELECT en las cuatro tablas POS (ver migraciones
-- 000026 y 000027). Por lo tanto, el error SQLSTATE 42501 recibido aquí es
-- de permiso de tabla, no de filtrado RLS. Ambos impiden el acceso, pero la
-- causa es distinta. Esto se documenta como limitación de la prueba.
-- ---------------------------------------------------------------------------
reset role;
set role anon;
select public.assert_blocked(
  'anon lee pos_products (permiso de tabla o RLS)',
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.assert_blocked(
  'anon lee pos_sales (permiso de tabla o RLS)',
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.assert_blocked(
  'anon lee pos_sale_items (permiso de tabla o RLS)',
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.assert_blocked(
  'anon lee operating_expenses (permiso de tabla o RLS)',
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');

select public.assert_blocked(
  'anon inserta operating_expenses',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'', ''Prueba anon'', ''Otros'', ''efectivo'', 10.00, ''11111111-1111-4111-8111-111111111101'')');

-- ---------------------------------------------------------------------------
-- Limpieza: todo se revierte al terminar la transacción.
-- ---------------------------------------------------------------------------
rollback;
