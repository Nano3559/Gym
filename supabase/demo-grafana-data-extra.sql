-- AMPLIACIÓN DE DATOS DE DEMOSTRACIÓN PARA GRAFANA — IRONFORGE GYM
-- -----------------------------------------------------------------------------
-- Script INCREMENTAL: complementa demo-grafana-data.sql, no lo sustituye.
-- Solo registros sintéticos etiquetados DEMO2. No se usan datos de socios reales.
-- Todos los IDs empiezan por 'd0000000-0000-4000-8001-' para poder borrarlos
-- con la reversión del final sin afectar al dataset original ('...-8000-').
-- Ejecutar con:
--   supabase db query --remote --yes --file supabase/demo-grafana-data-extra.sql
-- -----------------------------------------------------------------------------

-- 12 socios sintéticos adicionales para ampliar los gráficos de membresías,
-- planes y altas. Misma forma que el script base: hash inutilizable y sin datos
-- personales. El trigger de Auth crea su perfil básico automáticamente.
insert into auth.users
  (id, aud, role, email, encrypted_password, email_confirmed_at,
   raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select
  ('d0000000-0000-4000-8001-' || lpad((700000000000 + i)::text, 12, '0'))::uuid,
  'authenticated',
  'authenticated',
  'demo2.socio' || i || '@ironforge.test',
  md5('demo2-' || i || '-' || random()::text),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"gym_role":"member","demo":true}'::jsonb,
  now() - ((80 + i) || ' days')::interval,
  now()
from generate_series(1, 12) as g(i)
on conflict (id) do nothing;

-- Membresías: 24 registros nuevos.
-- 12 activas (una por socio nuevo; 5 Básico, 4 Completo, 3 Premium) y
-- 12 en otros estados para dar contraste a la gráfica de membresías.
with demo as (
  select
    i,
    ('d0000000-0000-4000-8001-' || lpad((100000000001 + i)::text, 12, '0'))::uuid as id,
    ('d0000000-0000-4000-8001-' || lpad((700000000000 + (((i - 1) % 12) + 1))::text, 12, '0'))::uuid as user_id,
    (array[
      '825e3176-16b1-4042-8fab-2124c294fe3a'::uuid, -- Plan Básico
      '75e09d19-2e62-479c-bd8c-f593eda36756'::uuid, -- Plan Completo
      '63b79592-ef3b-44d2-845a-35beae5921e0'::uuid  -- Plan Premium
    ])[case when i <= 12 then (array[1,1,1,1,1,2,2,2,2,3,3,3])[i] else ((i - 1) % 3) + 1 end] as plan_id,
    case when i <= 12 then 'activa'
         when i <= 16 then 'por_vencer'
         when i <= 19 then 'vencida'
         when i <= 22 then 'cancelada'
         else 'congelada' end as estado,
    now() - ((((i - 1) % 80) + 5) || ' days')::interval as inicio
  from generate_series(1, 24) as g(i)
)
insert into public.memberships
  (id, user_id, plan_id, fecha_inicio, fecha_vencimiento, estado, created_at,
   congelada_desde, congelada_hasta)
select
  id,
  user_id,
  plan_id,
  inicio,
  case when estado = 'vencida' then now() - (((i % 12) + 1) || ' days')::interval
       else now() + (((i % 25) + 4) || ' days')::interval end,
  estado,
  inicio,
  case when estado = 'congelada' then now() - interval '4 days' end,
  case when estado = 'congelada' then now() + interval '26 days' end
from demo
on conflict (id) do nothing;

-- Pagos: 240 registros en 90 días (88 % completados). Se reparten por todo el
-- periodo con importes crecientes para que la serie de ingresos tenga pendiente.
with demo as (
  select
    i,
    ('d0000000-0000-4000-8001-' || lpad((200000000001 + i)::text, 12, '0'))::uuid as id,
    ('d0000000-0000-4000-8001-' || lpad((700000000000 + (((i - 1) % 12) + 1))::text, 12, '0'))::uuid as user_id,
    (array[
      '825e3176-16b1-4042-8fab-2124c294fe3a'::uuid,
      '75e09d19-2e62-479c-bd8c-f593eda36756'::uuid,
      '63b79592-ef3b-44d2-845a-35beae5921e0'::uuid
    ])[((i - 1) % 3) + 1] as plan_id,
    160 + (i % 5) * 30 + (i % 7) * 10 + (i / 60) * 15 as monto,
    (array['qr','efectivo','tarjeta','transferencia'])[((i - 1) % 4) + 1] as metodo_pago,
    case when i % 23 = 0 then 'fallido'
         when i % 13 = 0 then 'pendiente'
         else 'completado' end as estado_pago,
    case when i % 2 = 0
      then '956fc809-3195-4335-a7ca-7f7c4c8a4b74'::uuid
      else '01a88e2b-c3a2-48f1-8692-e4f9f28ce428'::uuid
    end as cashier_id,
    now() - ((89 - ((i - 1) * 88) / 239) || ' days')::interval
      - ((i % 11) || ' hours')::interval as creado
  from generate_series(1, 240) as g(i)
)
insert into public.payments
  (id, user_id, plan_id, monto, metodo_pago, estado_pago, transaction_id, created_at, cashier_id)
select
  id, user_id, plan_id, monto, metodo_pago, estado_pago,
  'DEMO2-TRX-' || lpad(i::text, 6, '0'),
  creado,
  cashier_id
from demo
on conflict (id) do nothing;

-- Ventas POS: 300 registros en 90 días, con más operaciones en la segunda mitad
-- y fines de semana más fuertes. Los recibos usan otra serie (910000+).
with demo as (
  select
    i,
    ('d0000000-0000-4000-8001-' || lpad((300000000001 + i)::text, 12, '0'))::uuid as id,
    case when i % 2 = 0
      then '01a88e2b-c3a2-48f1-8692-e4f9f28ce428'::uuid
      else '956fc809-3195-4335-a7ca-7f7c4c8a4b74'::uuid
    end as cashier_id,
    (array['qr','efectivo','tarjeta','yape_plin'])[((i - 1) % 4) + 1] as metodo_pago,
    18 + (i % 11) * 8 + (i / 90) * 12 as total,
    (910000 + i)::bigint as receipt_number,
    now() - ((89 - ((i - 1) * 88) / 299) || ' days')::interval
      - ((i % 12) || ' hours')::interval as creado
  from generate_series(1, 300) as g(i)
)
insert into public.pos_sales
  (id, cashier_id, metodo_pago, total, receipt_number, created_at)
select id, cashier_id, metodo_pago, total, receipt_number, creado
from demo
on conflict (id) do nothing;

-- Ventas POS de las últimas 12 horas para que el rango de 24 h también
-- muestre actividad reciente en el dashboard de Ventas.
with demo as (
  select
    i,
    ('d0000000-0000-4000-8001-' || lpad((302000000000 + i)::text, 12, '0'))::uuid as id,
    case when i % 2 = 0
      then '956fc809-3195-4335-a7ca-7f7c4c8a4b74'::uuid
      else '01a88e2b-c3a2-48f1-8692-e4f9f28ce428'::uuid
    end as cashier_id,
    (array['qr','efectivo','tarjeta','yape_plin'])[((i - 1) % 4) + 1] as metodo_pago,
    20 + i * 6 as total,
    (920000 + i)::bigint as receipt_number,
    now() - ((i % 12) || ' hours')::interval as creado
  from generate_series(1, 18) as g(i)
)
insert into public.pos_sales
  (id, cashier_id, metodo_pago, total, receipt_number, created_at)
select id, cashier_id, metodo_pago, total, receipt_number, creado
from demo
on conflict (id) do nothing;

-- Asistencias: una serie diaria de 90 días con 8 visitas entre semana,
-- 12 en la segunda mitad y 4 los fines de semana. Aprox. 800 registros.
with dias as (
  select
    d,
    (now() - ((91 - d) || ' days')::interval)::date as dia,
    case when extract(isodow from (now() - ((91 - d) || ' days')::interval)) >= 6
         then 4 when d > 45 then 12 else 8 end as visitas
  from generate_series(1, 90) as g(d)
), demo as (
  select
    (d - 1) * 12 + s as i,
    ('d0000000-0000-4000-8001-' || lpad((400000000000 + (d - 1) * 12 + s)::text, 12, '0'))::uuid as id,
    ('d0000000-0000-4000-8001-' || lpad((700000000000 + (((d + s - 2) % 12) + 1))::text, 12, '0'))::uuid as user_id,
    case when s % 2 = 0
      then '01a88e2b-c3a2-48f1-8692-e4f9f28ce428'::uuid
      else '956fc809-3195-4335-a7ca-7f7c4c8a4b74'::uuid
    end as staff_id,
    case when ((d * 7 + s * 3) % 47) = 0 then 'denegado' else 'permitido' end as estado,
    (dia + ((7 + s) || ' hours')::interval) as fecha
  from dias cross join generate_series(1, 12) as g(s)
  where s <= visitas
)
insert into public.gym_attendance
  (id, user_id, staff_id, fecha, estado, motivo, created_at)
select
  id, user_id, staff_id, fecha, estado,
  case when estado = 'denegado'
    then 'DEMO2: credencial no válida'
    else 'DEMO2: ingreso de muestra' end,
  fecha
from demo
on conflict (id) do nothing;

-- Asistencias de las últimas 12 horas para que el rango de 24 h también
-- muestre actividad reciente.
with demo as (
  select
    i,
    ('d0000000-0000-4000-8001-' || lpad((402000000000 + i)::text, 12, '0'))::uuid as id,
    ('d0000000-0000-4000-8001-' || lpad((700000000000 + i)::text, 12, '0'))::uuid as user_id,
    case when i % 3 = 0 then 'denegado' else 'permitido' end as estado,
    now() - ((i % 12) || ' hours')::interval as fecha
  from generate_series(1, 12) as g(i)
)
insert into public.gym_attendance
  (id, user_id, staff_id, fecha, estado, motivo, created_at)
select
  id, user_id, '956fc809-3195-4335-a7ca-7f7c4c8a4b74'::uuid, fecha, estado,
  case when estado = 'denegado' then 'DEMO2: credencial no válida'
       else 'DEMO2: ingreso reciente' end,
  fecha
from demo
on conflict (id) do nothing;

-- Cierres de caja: 60 sesiones en 60 días con pequeñas diferencias de efectivo.
with demo as (
  select
    i,
    ('d0000000-0000-4000-8001-' || lpad((500000000001 + i)::text, 12, '0'))::uuid as id,
    case when i % 2 = 0
      then '956fc809-3195-4335-a7ca-7f7c4c8a4b74'::uuid
      else '01a88e2b-c3a2-48f1-8692-e4f9f28ce428'::uuid
    end as staff_id,
    now() - ((60 - i) || ' days')::interval - interval '9 hours' as inicio,
    250 + i * 5 as apertura,
    300 + (i % 9) * 65 as esperado,
    case when i % 7 = 0 then -8 when i % 7 = 4 then 6
         when i % 7 = 2 then 3 else 0 end as ajuste
  from generate_series(1, 60) as g(i)
)
insert into public.cash_register_sessions
  (id, staff_id, apertura_efectivo, inicio, cierre,
   efectivo_esperado, efectivo_declarado, diferencia, observacion)
select
  id, staff_id, apertura, inicio, inicio + interval '9 hours',
  apertura + esperado,
  apertura + esperado + ajuste,
  ajuste,
  'DEMO2: cierre de caja de muestra'
from demo
on conflict (id) do nothing;

-- Productos: 12 nuevos, 6 por debajo del mínimo para reforzar la alerta de stock.
with demo as (
  select
    i,
    ('d0000000-0000-4000-8001-' || lpad((600000000001 + i)::text, 12, '0'))::uuid as id,
    (array[
      'DEMO2 · Gel de dama',
      'DEMO2 · Barrita de cereal',
      'DEMO2 · Electrolitos en polvo',
      'DEMO2 · Vendaje elástico',
      'DEMO2 · Chompa deportiva',
      'DEMO2 · Short de compresión',
      'DEMO2 · Aminoácidos 300 g',
      'DEMO2 · Shaker 700 ml',
      'DEMO2 · Cuerda para saltar',
      'DEMO2 · Mancuerna 5 kg',
      'DEMO2 · Esterilla de yoga',
      'DEMO2 · Spray desinfectante'
    ])[i] as nombre,
    case when i <= 6 then i else 18 + i * 4 end as stock,
    case when i <= 2 then 8 else 5 end as stock_minimo
  from generate_series(1, 12) as g(i)
)
insert into public.pos_products
  (id, nombre, costo_compra, precio, stock, stock_minimo, activo, created_at, updated_at)
select
  id, nombre, 10 + i * 2, 22 + i * 6, stock, stock_minimo,
  true, now() - interval '50 days', now() - interval '1 day'
from demo
on conflict (id) do nothing;

-- REVERSIÓN (descomentar para borrar solo esta ampliación):
-- delete from public.payments               where id::text like 'd0000000-0000-4000-8001-%';
-- delete from public.memberships            where id::text like 'd0000000-0000-4000-8001-%';
-- delete from public.pos_sales              where id::text like 'd0000000-0000-4000-8001-%';
-- delete from public.gym_attendance         where id::text like 'd0000000-0000-4000-8001-%';
-- delete from public.cash_register_sessions where id::text like 'd0000000-0000-4000-8001-%';
-- delete from public.pos_products           where id::text like 'd0000000-0000-4000-8001-%';
-- delete from auth.users                    where id::text like 'd0000000-0000-4000-8001-7%';
