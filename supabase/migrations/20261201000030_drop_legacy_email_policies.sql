-- Módulo de seguridad — Eliminación de políticas RLS heredadas por correo.
--
-- Problema: la migración 20261005000006_reception_pos.sql creó seis políticas
-- que autorizan operaciones sobre POS y gastos operativos usando el correo
-- del JWT (auth.jwt() ->> 'email') en lugar del rol funcional
-- (public.current_gym_role() / app_metadata.gym_role).
--
-- La migración 20261006000007_admin_operations.sql creó políticas basadas en
-- rol para las mismas tablas, pero con nombres distintos, por lo que las
-- políticas antiguas siguen activas. Como las políticas RLS permisivas se
-- combinan con OR, un usuario con correo admin@ironforge.com o
-- recepcion@ironforge.com conserva acceso aunque su rol real sea 'member' o
-- 'disabled'.
--
-- Corrección: eliminar exclusivamente esas seis políticas heredadas.
-- Conservar las políticas nuevas basadas en current_gym_role().
-- Operación idempotente (DROP POLICY IF EXISTS).

-- 1. pos_products
drop policy if exists "Staff puede leer productos POS" on public.pos_products;
drop policy if exists "Admin gestiona productos POS" on public.pos_products;

-- 2. pos_sales
drop policy if exists "Staff puede leer ventas POS" on public.pos_sales;

-- 3. pos_sale_items
drop policy if exists "Staff puede leer detalle de ventas POS" on public.pos_sale_items;

-- 4. operating_expenses
drop policy if exists "Staff puede leer gastos operativos" on public.operating_expenses;
drop policy if exists "Staff puede registrar gastos operativos" on public.operating_expenses;

-- Las tablas permanecen con RLS habilitado y con las políticas basadas en
-- rol creadas en 20261006000007_admin_operations.sql.
