-- DATOS DE DEMOSTRACIÓN PARA GRAFANA — IRONFORGE GYM
-- -----------------------------------------------------------------------------
-- Solo registros sintéticos. No se usan datos de socios reales.
-- Se crean 4 usuarios de muestra con correo @ironforge.test, además de las
-- 2 cuentas de demostración ya existentes (alejandro@gmail.com y
-- alejandroyahirrosales@gmail.com). El personal de muestra es
-- admin@ironforge.com y recepcion@ironforge.com.
-- Todos los IDs empiezan por 'd0000000-0000-4000-8000-' para poder borrarlos
-- con la sentencia de reversión que aparece al final de este archivo.
-- Ejecutar con:
--   supabase db query --remote --yes --file supabase/demo-grafana-data.sql
-- -----------------------------------------------------------------------------

-- Socios sintéticos: 4 usuarios de Auth solo para las claves foráneas.
-- Contraseña imposible de usar: hash aleatorio, no credencial real.
insert into auth.users
  (id, aud, role, email, encrypted_password, email_confirmed_at,
   raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select
  ('d0000000-0000-4000-8000-' || lpad((700000000000 + i)::text, 12, '0'))::uuid,
  'authenticated',
  'authenticated',
  'demo.socio' || i || '@ironforge.test',
  md5('demo-' || i || '-' || random()::text),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"gym_role":"member","demo":true}'::jsonb,
  now() - interval '90 days',
  now()
from generate_series(1, 4) as g(i)
on conflict (id) do nothing;

-- Membresías: 12 registros en 90 días.
-- 6 activas (2 por plan, una por socio de muestra), 2 por vencer,
-- 1 vencida, 1 cancelada, 1 congelada y 1 por vencer adicional.
with demo as (
  select
    i,
    ('d0000000-0000-4000-8000-' || lpad((100000000000 + i)::text, 12, '0'))::uuid as id,
    (array[
      '35f0141f-ec5f-4e52-9839-229c161cb9c3'::uuid,
      '89b841af-e28a-4003-a630-1828a96581c3'::uuid,
      'd0000000-0000-4000-8000-700000000001'::uuid,
      'd0000000-0000-4000-8000-700000000002'::uuid,
      'd0000000-0000-4000-8000-700000000003'::uuid,
      'd0000000-0000-4000-8000-700000000004'::uuid
    ])[(i % 6) + 1] as user_id,
    (array[
      '825e3176-16b1-4042-8fab-2124c294fe3a'::uuid, -- Plan Básico
      '75e09d19-2e62-479c-bd8c-f593eda36756'::uuid, -- Plan Completo
      '63b79592-ef3b-44d2-845a-35beae5921e0'::uuid  -- Plan Premium
    ])[(i % 3) + 1] as plan_id,
    (array[
      'activa','activa','activa','activa','activa','activa',
      'por_vencer','por_vencer','vencida','cancelada','congelada','por_vencer'
    ])[i] as estado,
    now() - ((90 - i * 7) || ' days')::interval as inicio
  from generate_series(1, 12) as g(i)
)
insert into public.memberships
  (id, user_id, plan_id, fecha_inicio, fecha_vencimiento, estado, created_at,
   congelada_desde, congelada_hasta)
select
  id,
  user_id,
  plan_id,
  inicio,
  case when estado = 'vencida'
    then now() - interval '10 days'
    else now() + ((i * 3 + 5) || ' days')::interval
  end,
  estado,
  inicio,
  case when estado = 'congelada' then now() - interval '5 days' end,
  case when estado = 'congelada' then now() + interval '25 days' end
from demo;

-- Pagos: 70 registros en 90 días, mayoría completados.
-- transaction_id con prefijo DEMO para diferenciarlos de cobros reales.
with demo as (
  select
    i,
    ('d0000000-0000-4000-8000-' || lpad((200000000000 + i)::text, 12, '0'))::uuid as id,
    (array[
      '35f0141f-ec5f-4e52-9839-229c161cb9c3'::uuid,
      '89b841af-e28a-4003-a630-1828a96581c3'::uuid,
      'd0000000-0000-4000-8000-700000000001'::uuid,
      'd0000000-0000-4000-8000-700000000002'::uuid,
      'd0000000-0000-4000-8000-700000000003'::uuid,
      'd0000000-0000-4000-8000-700000000004'::uuid
    ])[(i % 6) + 1] as user_id,
    (array[
      '825e3176-16b1-4042-8fab-2124c294fe3a'::uuid,
      '75e09d19-2e62-479c-bd8c-f593eda36756'::uuid,
      '63b79592-ef3b-44d2-845a-35beae5921e0'::uuid
    ])[(i % 3) + 1] as plan_id,
    (array[180, 240, 300])[(i % 3) + 1] + (i % 4) * 10 as monto,
    (array['qr','efectivo','tarjeta','transferencia','yape_plin'])[(i % 5) + 1] as metodo_pago,
    case when i % 11 = 0 then 'fallido'
         when i % 7 = 0 then 'pendiente'
         else 'completado' end as estado_pago,
    case when i % 2 = 0
      then '956fc809-3195-4335-a7ca-7f7c4c8a4b74'::uuid
      else '01a88e2b-c3a2-48f1-8692-e4f9f28ce428'::uuid
    end as cashier_id,
    now() - ((90 - ((i - 1) * 89) / 69) || ' days')::interval
      - ((i % 12) || ' hours')::interval as creado
  from generate_series(1, 70) as g(i)
)
insert into public.payments
  (id, user_id, plan_id, monto, metodo_pago, estado_pago, transaction_id, created_at, cashier_id)
select
  id, user_id, plan_id, monto, metodo_pago, estado_pago,
  'DEMO-TRX-' || lpad(i::text, 6, '0'),
  creado,
  cashier_id
from demo;

-- Ventas POS: 100 registros (90 en 90 días + 10 en la última semana).
with demo as (
  select
    i,
    ('d0000000-0000-4000-8000-' || lpad((300000000000 + i)::text, 12, '0'))::uuid as id,
    case when i % 2 = 0
      then '956fc809-3195-4335-a7ca-7f7c4c8a4b74'::uuid
      else '01a88e2b-c3a2-48f1-8692-e4f9f28ce428'::uuid
    end as cashier_id,
    (array['qr','efectivo','tarjeta','yape_plin'])[(i % 4) + 1] as metodo_pago,
    15 + (i % 9) * 7.5 as total,
    (900000 + i)::bigint as receipt_number,
    now() - ((
      case when i <= 90 then 91 - i else ((i - 90) % 7) + 1 end
    ) || ' days')::interval - ((i % 10) || ' hours')::interval as creado
  from generate_series(1, 100) as g(i)
)
insert into public.pos_sales
  (id, cashier_id, metodo_pago, total, receipt_number, created_at)
select id, cashier_id, metodo_pago, total, receipt_number, creado
from demo;

-- Asistencias: 240 registros en 90 días (aprox. 2,7 por día), con denegados.
with demo as (
  select
    i,
    ('d0000000-0000-4000-8000-' || lpad((400000000000 + i)::text, 12, '0'))::uuid as id,
    (array[
      '35f0141f-ec5f-4e52-9839-229c161cb9c3'::uuid,
      '89b841af-e28a-4003-a630-1828a96581c3'::uuid,
      'd0000000-0000-4000-8000-700000000001'::uuid,
      'd0000000-0000-4000-8000-700000000002'::uuid,
      'd0000000-0000-4000-8000-700000000003'::uuid,
      'd0000000-0000-4000-8000-700000000004'::uuid
    ])[(i % 6) + 1] as user_id,
    case when i % 2 = 0
      then '01a88e2b-c3a2-48f1-8692-e4f9f28ce428'::uuid
      else '956fc809-3195-4335-a7ca-7f7c4c8a4b74'::uuid
    end as staff_id,
    case when i % 9 = 0 then 'denegado' else 'permitido' end as estado,
    now() - ((90 - ((i - 1) * 89) / 239) || ' days')::interval
      - ((i % 14) || ' hours')::interval as fecha
  from generate_series(1, 240) as g(i)
)
insert into public.gym_attendance
  (id, user_id, staff_id, fecha, estado, motivo, created_at)
select
  id, user_id, staff_id, fecha, estado,
  case when estado = 'denegado'
    then 'DEMO: credencial no válida'
    else 'DEMO: ingreso de muestra'
  end,
  fecha
from demo;

-- Cierres de caja: 20 sesiones cerradas en los últimos 30 días.
with demo as (
  select
    i,
    ('d0000000-0000-4000-8000-' || lpad((500000000000 + i)::text, 12, '0'))::uuid as id,
    case when i % 2 = 0
      then '01a88e2b-c3a2-48f1-8692-e4f9f28ce428'::uuid
      else '956fc809-3195-4335-a7ca-7f7c4c8a4b74'::uuid
    end as staff_id,
    now() - ((30 - ((i - 1) * 29) / 19) || ' days')::interval
      - interval '9 hours' as inicio,
    200 + i * 10 as apertura,
    300 + (i % 7) * 50 as esperado,
    case when i % 5 = 0 then -5 when i % 5 = 3 then 3 else 0 end as ajuste
  from generate_series(1, 20) as g(i)
)
insert into public.cash_register_sessions
  (id, staff_id, apertura_efectivo, inicio, cierre,
   efectivo_esperado, efectivo_declarado, diferencia, observacion)
select
  id, staff_id, apertura, inicio, inicio + interval '9 hours',
  apertura + esperado,
  apertura + esperado + ajuste,
  ajuste,
  'DEMO: cierre de caja de muestra'
from demo;

-- Productos: 10 de muestra, 4 con stock por debajo del mínimo.
with demo as (
  select
    i,
    ('d0000000-0000-4000-8000-' || lpad((600000000000 + i)::text, 12, '0'))::uuid as id,
    (array[
      'DEMO · Agua 500 ml',
      'DEMO · Bebida isotónica',
      'DEMO · Barrita de proteína',
      'DEMO · Guantes de entrenamiento',
      'DEMO · Proteína 1 kg',
      'DEMO · Creatina 300 g',
      'DEMO · Toalla de microfibra',
      'DEMO · Botella térmica',
      'DEMO · Cinta de resistencia',
      'DEMO · Calcetería deportiva'
    ])[i] as nombre,
    case when i <= 4 then i else 20 + i * 3 end as stock,
    5 as stock_minimo
  from generate_series(1, 10) as g(i)
)
insert into public.pos_products
  (id, nombre, costo_compra, precio, stock, stock_minimo, activo, created_at, updated_at)
select
  id, nombre, 8 + i * 2, 18 + i * 5, stock, stock_minimo,
  true, now() - interval '60 days', now() - interval '1 day'
from demo;

-- REVERSIÓN (descomentar para borrar solo estos registros):
-- delete from public.payments               where id::text like 'd0000000-0000-4000-8000-%';
-- delete from public.memberships            where id::text like 'd0000000-0000-4000-8000-%';
-- delete from public.pos_sales              where id::text like 'd0000000-0000-4000-8000-%';
-- delete from public.gym_attendance         where id::text like 'd0000000-0000-4000-8000-%';
-- delete from public.cash_register_sessions where id::text like 'd0000000-0000-4000-8000-%';
-- delete from public.pos_products           where id::text like 'd0000000-0000-4000-8000-%';
-- delete from auth.users                    where id::text like 'd0000000-0000-4000-8000-7%';
