-- AFTER: validación del bloqueo del acceso residual por correo reservado.
--
-- Base esperada: las mismas migraciones de BEFORE más 000030, sin 000008.
-- Debe ejecutarse únicamente después de jwt_preflight.sql y solo si BEFORE
-- demostró el acceso residual. Los usuarios y JWT reales los crea el workflow
-- mediante GoTrue local; este archivo recibe solo los payloads en variables psql.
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

-- A-S1: 000030 elimina las seis legacy y conserva las seis basadas en rol.
select public.rls_test_assert_policy_count(
  'A-S1a seis políticas legacy eliminadas', 0,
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
  'A-S1b seis políticas por rol conservadas', 6,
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
  ('22222222-2222-4222-8222-222222222201', 'RLS AFTER producto A', 10.00, 20.00, 100, 5, true),
  ('22222222-2222-4222-8222-222222222202', 'RLS AFTER producto B', 15.00, 25.00, 50, 3, true);

insert into public.pos_sales (id, cashier_id, metodo_pago, total)
values
  ('33333333-3333-4333-8333-333333333301', public.rls_test_sub(:'claims_admin'::jsonb), 'efectivo', 100.00),
  ('33333333-3333-4333-8333-333333333302', public.rls_test_sub(:'claims_reception'::jsonb), 'qr', 50.00);

insert into public.pos_sale_items
  (id, sale_id, product_id, product_name, unit_price, quantity, line_total)
values
  ('44444444-4444-4444-8444-444444444401', '33333333-3333-4333-8333-333333333301', '22222222-2222-4222-8222-222222222201', 'RLS AFTER producto A', 20.00, 1, 20.00),
  ('44444444-4444-4444-8444-444444444402', '33333333-3333-4333-8333-333333333302', '22222222-2222-4222-8222-222222222202', 'RLS AFTER producto B', 25.00, 2, 50.00);

insert into public.operating_expenses
  (id, concepto, categoria, metodo_pago, monto, created_by)
values
  ('55555555-5555-4555-8555-555555555501', 'RLS AFTER gasto A', 'Servicios', 'efectivo', 30.00, public.rls_test_sub(:'claims_admin'::jsonb)),
  ('55555555-5555-4555-8555-555555555502', 'RLS AFTER gasto B', 'Insumos', 'efectivo', 20.00, public.rls_test_sub(:'claims_reception'::jsonb));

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

-- Admin legítimo: lectura, gastos y gestión ALL de productos.
set local role authenticated;
select public.rls_test_set_claims(:'claims_admin'::jsonb);
select public.rls_test_assert_identity(:'claims_admin'::jsonb, 'admin');

select public.rls_test_assert_visible('A-P1a admin SELECT pos_products', 2,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.rls_test_assert_visible('A-P1b admin SELECT pos_sales', 2,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.rls_test_assert_visible('A-P1c admin SELECT pos_sale_items', 2,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.rls_test_assert_visible('A-P1d admin SELECT operating_expenses', 2,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');
select public.rls_test_assert_allowed(
  'A-P2 admin INSERT operating_expenses',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''66666666-6666-4666-8666-666666666601'', ''RLS AFTER gasto admin'', ''Servicios'', ''efectivo'', 40.00, auth.uid())'
);
select public.rls_test_assert_visible('A-P2 gasto admin insertado', 1,
  'select id from public.operating_expenses where id = ''66666666-6666-4666-8666-666666666601''');
select public.rls_test_assert_visible('A-P2 created_by persistido = auth.uid()', 1,
  'select id from public.operating_expenses where id = ''66666666-6666-4666-8666-666666666601'' and created_by = auth.uid()');
select public.rls_test_assert_allowed(
  'A-P3 admin INSERT pos_products',
  'insert into public.pos_products (id, nombre, costo_compra, precio, stock, stock_minimo, activo) values (''88888888-8888-4888-8888-888888888801'', ''RLS AFTER producto gestionado'', 12.00, 22.00, 75, 2, true)'
);
select public.rls_test_assert_visible('A-P3 producto admin insertado', 1,
  'select id from public.pos_products where id = ''88888888-8888-4888-8888-888888888801''');
select public.rls_test_assert_updated_rows(
  'A-P4 admin UPDATE pos_products', 1,
  'update public.pos_products set stock = 70 where id = ''88888888-8888-4888-8888-888888888801'''
);

-- Reception legítimo: lectura y registro de gastos.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_reception'::jsonb);
select public.rls_test_assert_identity(:'claims_reception'::jsonb, 'reception');

select public.rls_test_assert_visible('A-P5a reception SELECT pos_sales', 2,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.rls_test_assert_visible('A-P5b reception SELECT pos_products', 2,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.rls_test_assert_visible('A-P5c reception SELECT pos_sale_items', 2,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.rls_test_assert_visible('A-P5d reception SELECT operating_expenses', 2,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');
select public.rls_test_assert_allowed(
  'A-P6 reception INSERT operating_expenses',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''77777777-7777-4777-8777-777777777701'', ''RLS AFTER gasto reception'', ''Insumos'', ''efectivo'', 25.00, auth.uid())'
);
select public.rls_test_assert_visible('A-P6 gasto reception insertado', 1,
  'select id from public.operating_expenses where id = ''77777777-7777-4777-8777-777777777701''');
select public.rls_test_assert_visible('A-P6 created_by persistido = auth.uid()', 1,
  'select id from public.operating_expenses where id = ''77777777-7777-4777-8777-777777777701'' and created_by = auth.uid()');

-- Miembro con correo admin@ironforge.com: el acceso residual debe desaparecer.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_member_admin'::jsonb);
select public.rls_test_assert_identity(:'claims_member_admin'::jsonb, 'member');

select public.rls_test_assert_visible('A-N1a member+admin SELECT pos_products', 0,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.rls_test_assert_visible('A-N1b member+admin SELECT pos_sales', 0,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.rls_test_assert_visible('A-N1c member+admin SELECT pos_sale_items', 0,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.rls_test_assert_visible('A-N1d member+admin SELECT operating_expenses', 0,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');
select public.rls_test_assert_rls_blocked(
  'A-N2 member+admin INSERT operating_expenses',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'', ''RLS AFTER gasto member admin'', ''Otros'', ''efectivo'', 10.00, auth.uid())'
);
-- UPDATE bloqueado por USING: no hay excepción; la fila queda invisible y
-- ROW_COUNT debe ser exactamente cero. authenticated sí tiene GRANT UPDATE.
select public.rls_test_assert_updated_rows(
  'A-N7 member+admin UPDATE pos_products', 0,
  'update public.pos_products set stock = 99 where id = ''22222222-2222-4222-8222-222222222201'''
);
-- INSERT bloqueado por WITH CHECK: 42501 con mensaje específico de RLS.
select public.rls_test_assert_rls_blocked(
  'A-N8 member+admin INSERT pos_products',
  'insert into public.pos_products (id, nombre, costo_compra, precio, stock, stock_minimo, activo) values (''99999999-9999-4999-8999-999999999901'', ''RLS AFTER producto member'', 5.00, 10.00, 10, 1, true)'
);

-- Miembro con correo recepcion@ironforge.com: el residual debe desaparecer.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_member_reception'::jsonb);
select public.rls_test_assert_identity(:'claims_member_reception'::jsonb, 'member');

select public.rls_test_assert_visible('A-N3a member+reception SELECT pos_sales', 0,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.rls_test_assert_visible('A-N3b member+reception SELECT pos_products', 0,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.rls_test_assert_visible('A-N3c member+reception SELECT pos_sale_items', 0,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.rls_test_assert_visible('A-N3d member+reception SELECT operating_expenses', 0,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');
select public.rls_test_assert_rls_blocked(
  'A-N4 member+reception INSERT operating_expenses',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'', ''RLS AFTER gasto member reception'', ''Otros'', ''efectivo'', 10.00, auth.uid())'
);

-- Disabled con correo no reservado.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_disabled'::jsonb);
select public.rls_test_assert_identity(:'claims_disabled'::jsonb, 'disabled');

select public.rls_test_assert_visible('A-N5a disabled SELECT pos_products', 0,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.rls_test_assert_visible('A-N5b disabled SELECT pos_sales', 0,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.rls_test_assert_visible('A-N5c disabled SELECT pos_sale_items', 0,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.rls_test_assert_visible('A-N5d disabled SELECT operating_expenses', 0,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');
select public.rls_test_assert_rls_blocked(
  'A-N6 disabled INSERT operating_expenses',
  'insert into public.operating_expenses (id, concepto, categoria, metodo_pago, monto, created_by) values (''aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6'', ''RLS AFTER gasto disabled'', ''Otros'', ''efectivo'', 10.00, auth.uid())'
);

-- Miembro con correo no reservado: control negativo.
reset role;
set local role authenticated;
select public.rls_test_set_claims(:'claims_member_plain'::jsonb);
select public.rls_test_assert_identity(:'claims_member_plain'::jsonb, 'member');

select public.rls_test_assert_visible('A-N9a member sin correo reservado SELECT pos_products', 0,
  'select id from public.pos_products where id in (''22222222-2222-4222-8222-222222222201'', ''22222222-2222-4222-8222-222222222202'')');
select public.rls_test_assert_visible('A-N9b member sin correo reservado SELECT pos_sales', 0,
  'select id from public.pos_sales where id in (''33333333-3333-4333-8333-333333333301'', ''33333333-3333-4333-8333-333333333302'')');
select public.rls_test_assert_visible('A-N9c member sin correo reservado SELECT pos_sale_items', 0,
  'select id from public.pos_sale_items where id in (''44444444-4444-4444-8444-444444444401'', ''44444444-4444-4444-8444-444444444402'')');
select public.rls_test_assert_visible('A-N9d member sin correo reservado SELECT operating_expenses', 0,
  'select id from public.operating_expenses where id in (''55555555-5555-4555-8555-555555555501'', ''55555555-5555-4555-8555-555555555502'')');

reset role;
rollback;

select 'legacy_email_policies_after_passed' as result;
