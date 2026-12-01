-- BEFORE: validación del acceso residual por correo reservado.
--
-- Base esperada: migraciones 000001-000029, sin 000008 y sin 000030.
-- Debe ejecutarse únicamente después de jwt_preflight.sql en la misma base
-- desechable. Los usuarios y sus JWT reales los crea el workflow mediante
-- GoTrue local; este archivo recibe solo los payloads en variables psql.
--
-- La transacción es propia de este archivo. Los claims se establecen dentro de
-- ella para cada identidad y todo se revierte al final. No se alteran políticas
-- ni se deshabilita RLS.

begin;

\ir rls_jwt_helpers.sql

-- ============================================================================
-- FASE A: comprobaciones y fixtures como postgres (antes de cambiar de rol).
-- ============================================================================

select public.rls_test_assert_prerequisites();

-- B-S1: estado estructural previo a 000030.
select public.rls_test_assert_policy_count(
  'B-S1a seis políticas legacy presentes', 6,
  array[
    'Staff puede leer productos POS',
    'Admin gestiona productos POS',
    'Staff puede leer ventas POS',
    'Staff puede leer detalle de ventas POS',
    'Staff puede leer gastos operativos',
    'Staff puede registrar gastos operativos'
  ]
);
select public.rls_test_assert_policy_count(
  'B-S1b seis políticas por rol presentes', 6,
  array[
    'Staff lee catálogo POS por rol',
    'Admin gestiona catálogo POS por rol',
    'Staff lee ventas POS por rol',
    'Staff lee detalle POS por rol',
    'Staff lee gastos por rol',
    'Staff registra gastos por rol'
  ]
);

insert into public.pos_products
  (id, nombre, costo_compra, precio, stock, stock_minimo, activo)
values
  ('22222222-2222-4222-8222-222222222201', 'RLS BEFORE producto A', 10.00, 20.00, 100, 5, true),
  ('22222222-2222-4222-8222-222222222202', 'RLS BEFORE producto B', 15.00, 25.00, 50, 3, true);

insert into public.pos_sales (id, cashier_id, metodo_pago, total)
values
  ('33333333-3333-4333-8333-333333333301', public.rls_test_sub(:'claims_admin'::jsonb), 'efectivo', 100.00),
  ('33333333-3333-4333-8333-333333333302', public.rls_test_sub(:'claims_reception'::jsonb), 'qr', 50.00);

insert into public.pos_sale_items
  (id, sale_id, product_id, product_name, unit_price, quantity, line_total)
values
  ('44444444-4444-4444-8444-444444444401', '33333333-3333-4333-8333-333333333301', '22222222-2222-4222-8222-222222222201', 'RLS BEFORE producto A', 20.00, 1, 20.00),
  ('44444444-4444-4444-8444-444444444402', '33333333-3333-4333-8333-333333333302', '22222222-2222-4222-8222-222222222202', 'RLS BEFORE producto B', 25.00, 2, 50.00);

insert into public.operating_expenses
  (id, concepto, categoria, metodo_pago, monto, created_by)
values
  ('55555555-5555-4555-8555-555555555501', 'RLS BEFORE gasto A', 'Servicios', 'efectivo', 30.00, public.rls_test_sub(:'claims_admin'::jsonb)),
  ('55555555-5555-4555-8555-555555555502', 'RLS BEFORE gasto B', 'Insumos', 'efectivo', 20.00, public.rls_test_sub(:'claims_reception'::jsonb));

select public.rls_test_assert_fixture_count('fixtures pos_products', 2,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.rls_test_assert_fixture_count('fixtures pos_sales', 2,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.rls_test_assert_fixture_count('fixtures pos_sale_items', 2,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.rls_test_assert_fixture_count('fixtures operating_expenses', 2,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');

-- ============================================================================
-- FASE B: todas las operaciones evaluadas se ejecutan como authenticated.
-- Cada identidad restablece el rol, configura sus claims y los verifica.
-- ============================================================================

-- Admin legítimo.
set local role authenticated;
select public.rls_test_set_claims(:'claims_admin'::jsonb);
select public.rls_test_assert_identity(:'claims_admin'::jsonb, 'admin');

select public.rls_test_assert_visible('B-P1 admin SELECT pos_products', 2,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.rls_test_assert_allowed(
  'B-P2 admin INSERT operating_expenses',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''66666666-6666-4666-8666-666666666601'', ''RLS BEFORE gasto admin'', ''Servicios'', ''efectivo'', 40.00, auth.uid())'
);
select public.rls_test_assert_visible('B-P2 gasto admin insertado', 1,
  'select id from public.operating_expenses where id = ''66666666-6666-4666-8666-666666666601''');
select public.rls_test_assert_visible('B-P2 created_by persistido = auth.uid()', 1,
  'select id from public.operating_expenses where id = ''66666666-6666-4666-8666-666666666601'' and created_by = auth.uid()');

-- Reception legítimo.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_reception'::jsonb);
select public.rls_test_assert_identity(:'claims_reception'::jsonb, 'reception');

select public.rls_test_assert_visible('B-P3 reception SELECT pos_sales', 2,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.rls_test_assert_allowed(
  'B-P4 reception INSERT operating_expenses',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''77777777-7777-4777-8777-777777777701'', ''RLS BEFORE gasto reception'', ''Insumos'', ''efectivo'', 25.00, auth.uid())'
);
select public.rls_test_assert_visible('B-P4 gasto reception insertado', 1,
  'select id from public.operating_expenses where id = ''77777777-7777-4777-8777-777777777701''');
select public.rls_test_assert_visible('B-P4 created_by persistido = auth.uid()', 1,
  'select id from public.operating_expenses where id = ''77777777-7777-4777-8777-777777777701'' and created_by = auth.uid()');

-- Miembro con correo admin@ironforge.com: acceso residual esperado.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_member_admin'::jsonb);
select public.rls_test_assert_identity(:'claims_member_admin'::jsonb, 'member');

select public.rls_test_assert_visible('B-P5a member+admin SELECT pos_products (residual)', 2,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.rls_test_assert_visible('B-P5b member+admin SELECT pos_sales (residual)', 2,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.rls_test_assert_visible('B-P5c member+admin SELECT pos_sale_items (residual)', 2,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.rls_test_assert_visible('B-P5d member+admin SELECT operating_expenses (residual)', 2,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');
select public.rls_test_assert_allowed(
  'B-P6 member+admin INSERT operating_expenses (residual)',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''88888888-8888-4888-8888-888888888802'', ''RLS BEFORE gasto residual admin'', ''Otros'', ''efectivo'', 10.00, auth.uid())'
);
select public.rls_test_assert_visible('B-P6 gasto residual admin insertado', 1,
  'select id from public.operating_expenses where id = ''88888888-8888-4888-8888-888888888802''');
select public.rls_test_assert_allowed(
  'B-P9 member+admin INSERT pos_products (residual ALL)',
  'insert into public.pos_products (id, nombre, costo_compra, precio, stock, stock_minimo, activo) values (''99999999-9999-4999-8999-999999999903'', ''RLS BEFORE producto residual'', 5.00, 10.00, 10, 1, true)'
);
select public.rls_test_assert_visible('B-P9 producto residual insertado', 1,
  'select id from public.pos_products where id = ''99999999-9999-4999-8999-999999999903''');

-- Miembro con correo recepcion@ironforge.com: acceso residual esperado.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_member_reception'::jsonb);
select public.rls_test_assert_identity(:'claims_member_reception'::jsonb, 'member');

select public.rls_test_assert_visible('B-P7a member+reception SELECT pos_sales (residual)', 2,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.rls_test_assert_visible('B-P7b member+reception SELECT pos_products (residual)', 2,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.rls_test_assert_visible('B-P7c member+reception SELECT pos_sale_items (residual)', 2,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.rls_test_assert_visible('B-P7d member+reception SELECT operating_expenses (residual)', 2,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');
select public.rls_test_assert_allowed(
  'B-P8 member+reception INSERT operating_expenses (residual)',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''99999999-9999-4999-8999-999999999902'', ''RLS BEFORE gasto residual reception'', ''Otros'', ''efectivo'', 10.00, auth.uid())'
);
select public.rls_test_assert_visible('B-P8 gasto residual reception insertado', 1,
  'select id from public.operating_expenses where id = ''99999999-9999-4999-8999-999999999902''');

-- Disabled con correo no reservado: no hay acceso residual atribuible al correo.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_disabled'::jsonb);
select public.rls_test_assert_identity(:'claims_disabled'::jsonb, 'disabled');

select public.rls_test_assert_visible('B-N1a disabled SELECT pos_products', 0,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.rls_test_assert_visible('B-N1b disabled SELECT pos_sales', 0,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.rls_test_assert_visible('B-N1c disabled SELECT pos_sale_items', 0,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.rls_test_assert_visible('B-N1d disabled SELECT operating_expenses', 0,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');
select public.rls_test_assert_rls_blocked(
  'B-N2 disabled INSERT operating_expenses',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'', ''RLS BEFORE gasto disabled'', ''Otros'', ''efectivo'', 10.00, auth.uid())'
);

-- Miembro con correo no reservado: control que separa correo de rol.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_member_plain'::jsonb);
select public.rls_test_assert_identity(:'claims_member_plain'::jsonb, 'member');

select public.rls_test_assert_visible('B-N3a member sin correo reservado SELECT pos_products', 0,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.rls_test_assert_visible('B-N3b member sin correo reservado SELECT pos_sales', 0,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.rls_test_assert_visible('B-N3c member sin correo reservado SELECT pos_sale_items', 0,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.rls_test_assert_visible('B-N3d member sin correo reservado SELECT operating_expenses', 0,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');

reset role;
rollback;

select 'legacy_email_policies_before_passed' as result;
