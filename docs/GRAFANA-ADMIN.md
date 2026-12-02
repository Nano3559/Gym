# Panel administrativo con Grafana

Grafana se usa **solo como visualización**. La aplicación no guarda tokens de Grafana ni credenciales
de base de datos: el navegador abre dashboards embebidos y Grafana consulta Supabase con un usuario de
lectura limitada. La integración queda inactiva si no se configura la URL, sin romper el panel.

Hay **un dashboard por dato** y un resumen general. Cada dashboard se aprovisiona automáticamente desde
`grafana/dashboards/*.json`.

---

## 1. Qué ve el administrador

La sección **Métricas (Grafana)** aparece solo con rol `admin` en `frontend-web/src/lib/panelSections.js`.
Muestra un selector de dashboard, un selector de rango (24 h, 7, 30 y 90 días), recarga manual y enlace
para abrir Grafana en otra pestaña.

Además, **cada sección del panel incrusta su propio dashboard** encima de sus controles. El mapa se define
en `frontend-web/src/lib/grafanaSectionMap.js` y se aplica desde `AdminPanel.jsx` con el componente
reutilizable `SectionGrafanaChart.jsx`.

| Sección del panel | Dashboard incrustado |
|---|---|
| Dashboard | Resumen general |
| Control de Asistencia | Asistencias |
| Gestión de Clientes | Estado de membresías |
| Caja (y auditoría) | Caja |
| POS / Productos | Stock bajo |
| Reportes | Resumen general |
| Finanzas | Ingresos + Ventas POS |
| Gestión de Planes | Planes activos |
| Métricas (Grafana) | Selector completo, sin cambios |
| Staff | Sin gráfico |

Cada gráfico se abre con un rango de **90 días** y ofrece **Recargar** y **Abrir en Grafana**. Los
controles nativos permanecen debajo y siguen funcionando igual: el iframe es una vista agregada de solo
lectura, no sustituye a las tablas operativas. Esto explica que **Control de Asistencia** pueda mostrar
una lista vacía: ese control filtra las asistencias de *hoy*, mientras los datos de demostración están
repartidos en los últimos 90 días y por eso sí aparecen en el gráfico.

| Dashboard (UID) | Archivo | Fuente | Para qué sirve |
|---|---|---|---|
| Resumen general (`ironforge-admin`) | `ironforge-admin.json` | Todas las tablas de la columna siguiente | Vista conjunta de los siete datos |
| Ingresos (`ironforge-ingresos`) | `ironforge-ingresos.json` | `payments` con `estado_pago='completado'` | Evolución real de cobros, sin pendientes ni fallidos |
| Ventas POS (`ironforge-ventas-pos`) | `ironforge-ventas-pos.json` | `pos_sales` | Ventas diarias de recepción |
| Asistencias (`ironforge-asistencias`) | `ironforge-asistencias.json` | `gym_attendance` | Ingresos permitidos frente a denegados |
| Membresías (`ironforge-membresias`) | `ironforge-membresias.json` | `memberships.estado` | Activas, por vencer, vencidas y canceladas |
| Planes activos (`ironforge-planes`) | `ironforge-planes.json` | `memberships` + `plans` | Socios activos por plan y desglose por plan y estado |
| Caja (`ironforge-caja`) | `ironforge-caja.json` | `cash_register_sessions` | Diferencias entre esperado y declarado |
| Stock bajo (`ironforge-stock`) | `ironforge-stock.json` | `pos_products` | Reposición pendiente del POS |

Los paneles son agregados; no muestran nombres, correos ni teléfonos de socios.

### Qué muestra cada gráfica

| Gráfica | Tipo y fuente | Cómo leerla |
|---|---|---|
| Resumen general | 7 paneles: barras de ingresos, línea de ventas, barras de asistencias, barras de membresías, barras de socios activos por plan y 2 tablas | Vista conjunta. Se incrusta en **Dashboard** y **Reportes**. |
| Ingresos | Barras temporales; suma mensual de `payments` con `estado_pago='completado'` | Cobros efectivos, no intenciones de pago: excluye pendientes y fallidos. Con datos DEMO hay 4 meses con tendencia creciente. |
| Ventas POS | Línea temporal; suma diaria de `total` en `pos_sales` | Facturación de recepción por día. Con DEMO cubre 90 días, con picos de fin de semana y 18 ventas en las últimas 24 h. |
| Asistencias | Barras por día con dos series de `gym_attendance`: `permitido` y `denegado` | Volumen de ingresos y rechazos. Con DEMO: 952 permitidas y 45 denegadas en 90 días. |
| Membresías | Barras; recuento de `memberships` agrupado por `estado` | Corte actual, no depende del rango de fechas. Con DEMO: 18 activas, 7 por vencer, 4 vencidas, 4 canceladas y 3 congeladas. |
| Planes activos | 2 barras: socios activos por plan y desglose de todas las membresías por plan y estado | Arriba, 7 Básico / 6 Completo / 5 Premium. Abajo, el detalle de los cinco estados por plan. Antes era un pastel que al incrustarse dibujaba una sola porción; se cambió a barras, el mismo tipo que ya funciona en Membresías. |
| Caja | Tabla con los 20 últimos cierres (`cierre is not null`) de `cash_register_sessions` | Apertura, esperado, declarado y **diferencia**: 0 es cuadre correcto; positivo o negativo señala descuadre. |
| Stock bajo | Tabla de `pos_products` activos con `stock <= stock_minimo`, ordenada por stock | Lista de reposición pendiente, no una serie temporal. Con DEMO hay 9 productos en alerta. |

---

## 2. Puesta en marcha

### 2.1 Usuario de base de datos de solo lectura

`supabase/grafana_reader_role.sql` crea el rol `grafana_reader` con `GRANT SELECT` **por columna**, no
sobre tablas completas: no puede leer `profiles`, `auth.users`, `qr_code_payload` ni datos personales.
El placeholder `CAMBIAR_ESTA_CONTRASENA` se sustituye por una contraseña larga y única antes de ejecutarlo.

En este equipo el rol ya fue creado con el CLI de Supabase (`supabase db query --remote --yes --file ...`):

```bash
supabase db query --remote --yes --file supabase/grafana_reader_role.sql
```

Para regenerar la contraseña, vuelve a ejecutar el SQL con otro valor y actualiza `grafana/.env`.

Además, `supabase/grafana_reader_policies.sql` añade siete políticas `SELECT` **específicas para
`grafana_reader`**. Son necesarias porque las políticas habituales exigen `auth.uid()` o un rol
autenticado: sin ellas el datasource conecta, pero todas las consultas devuelven 0 filas. Estas
políticas no cambian el acceso de socios ni de personal.

```bash
supabase db query --remote --yes --file supabase/grafana_reader_policies.sql
```

### 2.2 Grafana local sin Docker

No hay Docker instalado, así que el arranque usa el binario oficial de Grafana directamente:

1. Copia `grafana/.env.example` a `grafana/.env` y rellena los cinco valores. El usuario del pooler
   sigue el formato `grafana_reader.<project-ref>` (por ejemplo, `grafana_reader.fdgjpdmdjqnxtltrugrq`).
   Usa el **Session pooler** (puerto 5432), no el transaction pooler, con SSL.
2. Levanta el servicio:

   ```bash
   node grafana/start-local.mjs
   ```

   El script descarga Grafana 11.6.0 una sola vez a `%TEMP%/opencode`, lo extrae, inicia el proceso en
   segundo plano y espera a que `http://127.0.0.1:3000/api/health` responda. Los logs quedan en
   `%TEMP%/opencode/grafana-runtime/grafana.log`. Para detenerlo, usa el PID guardado en
   `%TEMP%/opencode/grafana-runtime/grafana.pid`.

   Para Expo, donde el proceso no debe apagarse al cerrar un shell, usa
   `node grafana/start-local.mjs --foreground`: Grafana queda unido a esa terminal y se detiene con
   Ctrl+C.

3. El provisioning crea el datasource `ironforge-postgres` y los ocho dashboards sin intervención manual.

Si más adelante hay Docker disponible, `grafana/docker-compose.yml` hace lo mismo con:

```bash
cd grafana
docker compose up -d
```

### 2.3 Frontend

Copia `frontend-web/.env.example` a `frontend-web/.env.local` y deja:

```text
VITE_GRAFANA_BASE_URL=http://127.0.0.1:3000
VITE_GRAFANA_DASHBOARD_UID=ironforge-admin
VITE_GRAFANA_ORG_ID=1
```

`VITE_GRAFANA_DASHBOARD_UID=ironforge-admin` activa el selector para elegir cualquier dashboard. Si se
configura otro UID, el panel muestra únicamente ese dashboard y el selector se oculta.

Reinicia `npm run dev`, entra como administrador y abre cualquiera de las secciones del mapa anterior;
el gráfico correspondiente aparece al inicio de la sección. **Métricas (Grafana)** conserva el selector
completo para explorar los ocho dashboards.

### 2.4 Datos de demostración

Para la exposición se cargaron registros **sintéticos** en las siete tablas operativas con
`supabase/demo-grafana-data.sql`. No son datos de socios reales: los cuatro socios de muestra son
usuarios nuevos con correo `@ironforge.test` y los dos socios restantes son las cuentas de
demostración del proyecto. Los importes, asistencias y cierres se etiquetan con `DEMO` en los campos
de texto y los IDs empiezan por `d0000000-0000-4000-8000-`.

Incluye 12 membresías (6 activas, 2 por plan), 70 pagos, 100 ventas POS, 240 asistencias, 20 cierres
de caja y 10 productos (4 con stock bajo), repartidos en los últimos 90 días. El mismo archivo lleva
al final una reversión comentada para borrar solo esos registros.

```bash
supabase db query --remote --yes --file supabase/demo-grafana-data.sql
```

Para que las gráficas tengan más historia y contraste se ejecuta además la ampliación
`supabase/demo-grafana-data-extra.sql`. Es **incremental y reversible**: usa otro prefijo de ID
(`d0000000-0000-4000-8001-`), etiquetas `DEMO2` y `on conflict (id) do nothing`, así que puede
volver a ejecutarse sin duplicar registros. Añade 12 socios, 24 membresías (12 activas, 5/4/3 por
plan), 240 pagos, 318 ventas POS (18 de ellas en las últimas 24 h), 772 asistencias (24 recientes),
60 cierres de caja y 12 productos (6 con stock bajo).

```bash
supabase db query --remote --yes --file supabase/demo-grafana-data-extra.sql
```

Totales resultantes: 310 pagos, 418 ventas POS, 1012 asistencias (952 permitidas y 45 denegadas en
90 días), 36 membresías (18 activas), 80 cierres de caja y 9 productos con stock bajo. Cada archivo
lleva su propia reversión comentada al final; los prefijos `8000` y `8001` permiten borrarlos por
separado sin tocar datos reales.

---

## 3. Seguridad y límites

- **Nunca** se usa `SUPABASE_SERVICE_ROLE_KEY` en el frontend ni en Grafana. Solo el rol
  `grafana_reader`, con columnas limitadas; su contraseña vive únicamente en `grafana/.env` (ignorado).
- `grafanaConfig.js` valida que la URL sea `http(s)` con host; rechaza esquemas como `javascript:`.
- El iframe no usa `sandbox` que bloquee cookies, porque Grafana necesita su sesión. No se añade
  `allow-top-navigation`, así que el dashboard no puede sacar a la aplicación de su marco.
- `GF_SECURITY_ALLOW_EMBEDDING=true` es obligatorio para embeber. La configuración local activa
  `GF_AUTH_ANONYMOUS_ENABLED=true` **solo para desarrollo**: cualquier persona que alcance el puerto 3000
  podría ver los dashboards. En producción, desactívalo y exige inicio de sesión en Grafana; sirve Grafana
  en un subdominio propio para evitar bloqueos de cookies de terceros.
- **Métricas (Grafana)** sigue siendo solo para administradores. Los gráficos por sección aparecen solo
  en módulos visibles para cada rol (por ejemplo, Asistencia también para recepción y entrenador) y son
  agregados sin nombres, correos ni teléfonos. La autoridad real está en el rol de administrador y en el
  datasource de solo lectura; los datos se sirven por Grafana, no por la API del frontend.
- Si la URL no está configurada, `AdminGrafanaPanel` muestra las instrucciones y `SectionGrafanaChart`
  no renderiza nada: la sección sigue funcionando con sus controles habituales, sin iframe roto.

---

## 4. Verificación

```bash
cd frontend-web
npm.cmd run test:grafana     # configuración y mapa sección → dashboard
npm.cmd run test:panel       # incluye la visibilidad de la sección por rol
npm.cmd run test:ci          # incluye ambos tests de Grafana automáticamente
npm.cmd run lint
npm.cmd run build
```

Comprobación visual: con Grafana encendido, abre **Control de Asistencia** y confirma que aparece
`DATOS EN GRAFANA · ASISTENCIAS` con el panel *Asistencias por día*; repite con Finanzas (dos gráficos),
Caja, Productos, Clientes y Planes.

Sin Grafana encendido, la aplicación sigue funcionando: el panel muestra el aviso de configuración.
