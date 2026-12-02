# Informe de proyecto — IronForge Gym

**Sistema de Gestión y Portal de Reservas**

- Fecha del documento: **20 de noviembre de 2026**
- Estado del árbol de trabajo: `main`, HEAD `23686cf`, con cambios locales sin consolidar (ver §3.4)
- Propósito: documento de apoyo para la evaluación final del proyecto terminado

## Cómo se organiza este informe

| Criterio de evaluación | Sección |
|---|---|
| Perfil del proyecto | §1 |
| Marco teórico de los componentes utilizados | §2 |
| Cronograma | §3 |
| Propuesta / ingeniería del proyecto: descripción, software y hardware, reportes y base de datos | §4 |
| Resultados, limitaciones y fuentes | §5 y §6 |

---

## 1. Perfil del proyecto

### 1.1 Identificación

IronForge Gym es una **plataforma integral para la gestión operativa de un gimnasio y, al mismo tiempo, un portal de reservas para el socio**. Existe como aplicación web (React) y como aplicación móvil (Flutter), ambas respaldadas por una misma base de datos en Supabase. La operación administrativa se apoya en un panel con asistencia, clientes, caja, POS, finanzas, reportes y métricas visuales.

El nombre y el enunciado literal del repositorio es: *«IronForge Gym — Sistema de Gestión y Portal de Reservas»* (`README.md`, línea 1).

### 1.2 Contexto y problema que atiende

Un gimnasio requiere coordinar simultáneamente tres procesos que normalmente viven en herramientas separadas:

1. **Relación con el socio**: planes, membresías, reserva de clases con cupos, pase digital y asistencia.
2. **Operación económica**: cobros, punto de venta, caja, inventario y reportes financieros.
3. **Seguimiento del socio**: nutrición, entrenamiento, peso y proyección de resultados.

El problema que aborda el proyecto es la **fragmentación** de esos procesos: el proyecto los unifica en una sola plataforma con una única fuente de datos, control de acceso por rol y trazabilidad de las operaciones sensibles mediante funciones de base de datos.

### 1.3 Objetivos

**Objetivo general.** Construir un sistema unificado de gestión de gimnasio y reservas, accesible desde web y móvil, con información operativa confiable y explicable para administración, recepción, entrenadores y socios.

**Objetivos específicos.**

- Digitalizar el ciclo completo de alta de socio → elección de plan → pago → membresía activa → reserva → asistencia.
- Controlar cupos y evitar reservas duplicadas o por encima de la capacidad.
- Centralizar caja, POS, inventario y reportes en un panel con permisos diferenciados.
- Incorporar visión por computador para el conteo de repeticiones y el escáner nutricional.
- Proporcionar seguimiento de progreso con estimaciones **explicables** y consentimiento del usuario.
- Exponer la información agregada en dashboards de Grafana sin entregar credenciales de base de datos al navegador.

### 1.4 Alcance funcional

Se documentan **15 funcionalidades** en `README.md` y `docs/REQUERIMIENTOS.md`: landing, servicios, planes, registro, horarios y matriz de clases, reservas, entrenadores, panel administrativo, CRUD de clientes, membresías, asistencia, pagos, reportes, contacto y seguimiento de progreso/nutrición/entrenamiento. El ámbito móvil añade **pase digital QR** y **escáner QR para recepción**.

| Estado | Elementos |
|---|---|
| Implementado | Web responsive, reservas con cupos y Realtime, panel admin, CRUD, asistencia, pase QR, módulos de progreso, 131 ejercicios con cámara |
| Simulado intencionalmente | Flujo de pago (sin pasarela comercial real) y demostración `?demo=predictivo` |
| Pendiente de validación | RLS real en Supabase, cámara física, piloto con socios, aplicación de migraciones 15–24 en remoto |
| No adoptado | DIETFITS, NHANES como entrenamiento, modelos de los Sprints 7–8 y MLP como modelo principal |

### 1.5 Usuarios y roles

El modelo de autorización distingue cinco roles derivados del claim `app_metadata.gym_role` y resueltos en servidor por `current_gym_role()`:

| Rol | Acceso principal |
|---|---|
| `admin` | Panel completo: Dashboard, Asistencia, Clientes, Caja/POS, Catálogo, Reportes, Finanzas, Planes, Staff |
| `reception` | Dashboard, Asistencia, Clientes, Caja/POS |
| `trainer` | Dashboard, Asistencia, construcción y asignación de rutinas |
| `member` | Portal de socio: planes, reservas, pase QR, rutinas, diario y progreso |
| `disabled` | Sin acceso; estado para cuentas dadas de baja |

La matriz vigente del panel corresponde al Lote 5A documentado en `docs/PLAN_MEJORA_PANEL_ADMIN_RECEPCION.md`. Configuración fue retirada de la navegación.

### 1.6 Equipo

Según el historial Git (`git log --all`), contribuyeron cuatro cuentas: `rodrigsan`, `kiaramontalvorimbaldo-cmyk`, `AlejandroYahirRosales` y `Omar Mercado`. El trabajo se desarrolló principalmente en ramas de funcionalidad y se integró mediante pull requests.

---

## 2. Marco teórico de los componentes utilizados

### 2.1 Stack y fundamento de cada componente

| Componente | Tecnología | Fundamento y razón de uso |
|---|---|---|
| Interfaz web | React 19 + Vite 8 | Interfaz declarativa por componentes; empaquetado rápido y división de código para cargar módulos pesados (visión, modelos) solo cuando se necesitan. |
| Estilos | Tailwind CSS 4 | Sistema de utilidades para diseño responsive y mobile-first, con paleta oscura y acento naranja. |
| Cliente de datos | @supabase/supabase-js 2.112 | Cliente oficial de Supabase: Auth, Postgres, Realtime y Storage desde el navegador. |
| Backend y datos | Supabase (PostgreSQL 15, Auth, Realtime, RLS, RPC, Edge Functions) | Base de datos relacional con **Row Level Security**: la autorización se ejecuta en el servidor, no en la interfaz. Realtime mantiene actualizados los cupos. |
| Lenguaje de funciones | SQL / PL/pgSQL / TypeScript en Edge Functions | Operaciones sensibles (pago, caja, reserva, membresía) se envuelven en RPC atómicas para evitar escrituras parciales. |
| App móvil | Flutter / Dart 3.13 | Un único código fuente para Android, iOS y escritorio; cliente Supabase y QR nativos. |
| Visión por computador | MediaPipe Tasks Vision 1.0 | Detección de *landmarks* corporales en el navegador (modelo `pose_landmarker_lite`), sin envío de video a servidores. |
| Análisis de imagen | Gemini Vision | Captura **una sola** JPEG reducida a 1024 px para el escáner nutricional; petición cancelable con `AbortController`. |
| Analítica | Grafana + datasource PostgreSQL | Visualización agregada y de solo lectura mediante un usuario dedicado `grafana_reader`. |
| IA / estadística | Ridge con prior fisiológico | Regresión lineal regularizada: la complejidad se limita deliberadamente porque los datos disponibles no sostienen un modelo más grande. |
| Calidad | Node 24, oxlint, `node:test`, c8, Jenkins | Verificación automatizada de lógica, renderizado y regresiones antes de la entrega. |

### 2.2 Modelo de datos y autorización

La base de datos emplea **tablas por entidad de negocio** y **políticas RLS por rol y propietario**. El rol efectivo se lee del JWT (`current_gym_role()`), con un mecanismo de respaldo por correo para las cuentas institucionales. Las operaciones que afectan dinero o cupos se implementan como **RPC atómicas**: `reservar_clase`, `procesar_pago_exitoso`, `register_pos_sale`, `open_cash_register`, `close_cash_register`, `freeze_membership` y `restart_progress_projection`.

Concepto clave: **la interfaz puede mostrar u ocultar botones, pero eso no es seguridad**; la seguridad real reside en las políticas RLS y en que las RPC validan al usuario. Esa distinción explica por qué la auditoría reporta hallazgos abiertos incluso cuando la UI aplica filtros correctamente (§4.8).

### 2.3 Visión por computador y conteo de ejercicios

La detección de pose produce puntos anatómicos (*landmarks*) por frame. Sobre esos puntos se calculan ángulos y distancias normalizadas, y una **máquina de estados** decide cuándo una repetición es válida: exige fase inicial, recorrido correcto y vuelta a la posición, con tolerancias para pérdidas breves de visibilidad y protecciones contra movimientos demasiado rápidos.

El inventario alcanza **131 ejercicios y 131 analizadores**: 55 analizadores angulares, 19 por coordenadas, 5 alternantes, 5 de secuencia, 39 isométricos y 8 específicos con adaptador. De los 131 ejercicios, 92 son de repeticiones, 39 de tiempo y 22 unilaterales.

La **calidad adaptativa** (`fpsMonitor.js`) ajusta resolución y frecuencia para sostener ≈30 FPS: nivel alto 30 fps/escala 1, medio 30 fps/0,75, bajo 20 fps/0,6; con 12 frames de calentamiento y ventana de 2000 ms.

### 2.4 Fundamento del modelo predictivo

El modelo vigente, `app-tracking-ridge-v1`, es **aprendizaje supervisado de regresión**: Ridge con prior fisiológico. Parte de 84 días deterministas de seguimiento, deriva 11 observaciones semanales y usa cinco variables: `deficit100kcal`, `strengthHours`, `strengthTons`, `proteinPerKg` y `adherence`. La etiqueta es `observedKgWeek` (diferencia semanal de peso). La división es 7/2/2.

La forma cerrada de Ridge con prior es:

`β = (XᵀX + Λ)⁻¹ · (Xᵀy + Λ · prior)`

El déficit de 100 kcal/día equivale a `100 × 7 / 7700 ≈ 0,0909 kg/semana` (7700 kcal por kg de grasa). El coeficiente aprendido fue `0,089777`, muy cercano al previo, lo que constituye una comprobación de coherencia fisiológica. Métricas: MAE entrenamiento `0,013`, validación `0,0298`, prueba `0,0359 kg/semana`; con solo el prior, MAE prueba `0,0061 kg/semana`.

El marco teórico del hito 4 incluye además Mifflin–St Jeor para gasto basal, MET del compendio de actividades, balance energético, medianas semanales, tendencia, *split conformal* y métricas MAE/RMSE/R²/sesgo/cobertura, junto a ejes de consentimiento, gobernanza y sesgo.

**Distinción importante:** el modelo Ridge es una **demostración académica explicable y no está en producción**. El método operativo sigue siendo `observed-weekly-v2`. DIETFITS se descartó (MAE `0,5371 kg/mes`, R² `0,0035`, licencia "No License" y sin variables de fuerza) y NHANES se empleó solo como evidencia y calibración de previos (correlación `−0,0203`, 32 % de etiquetas en cero).

### 2.5 Fundamento de la visualización analítica

Grafana actúa como **capa de presentación desacoplada**: el navegador incrusta dashboards y Grafana consulta Supabase por separado con un usuario de solo lectura. Esto evita exponer credenciales en el frontend y permite que la agregación (sumas, conteos, agrupaciones) ocurra en SQL. Las consultas usan `$__timeFilter` sobre columnas de fecha; los cortes de estado (membresías, stock) son transversales y no dependen del rango temporal.

### 2.6 Requisitos no funcionales

- Responsive y mobile-first; textos en español; paleta oscura con acento naranja.
- Autenticación Supabase Auth con persistencia de sesión y RLS.
- Secretos fuera del frontend; la service role key aparece únicamente en la Edge Function `manage-staff`.
- Cupos en Realtime; sin reservas duplicadas ni sobre capacidad.
- Objetivo de ≥30 FPS en el entrenador por cámara y almacenamiento local <2 GB.

---

## 3. Cronograma

### 3.1 Datos globales

| Dato | Valor |
|---|---|
| Primer commit | **19 de agosto de 2026** (`262b8f1`, «primer paso») |
| Último commit | **17 de noviembre de 2026** (`23686cf`, merge PR #14) |
| Duración con commits | ≈ **90 días** |
| Commits totales | **63** (12 merges y 51 no merge); solo 6 están directamente en `main` |
| Distribución mensual | Agosto 24, septiembre 23, octubre 9, noviembre 7 |
| Mayor actividad | 29 ago–2 sep (27 commits) y 29 sep–8 oct (17 commits) |

> Nota metodológica: el cronograma se construyó con `git log --all`. Usar solo `git log` sobre `main` mostraría 6 commits y perdería todo el trabajo de ramas. El repositorio no contiene la palabra «cronograma»; los documentos equivalentes son `agente.md`, `ESTADO_SPRINTS.md`, `AGENTE-HITO4.md`, `PROPUESTA-HITO4.md` y `docs/hito4/sprint-*.md`.

### 3.2 Fases de ejecución

| # | Fase | Periodo | Entregable y evidencia |
|---|---|---|---|
| 1 | Arranque y arquitectura base | 19–21 ago | Landing y conexión Supabase (`262b8f1`, `ec786cc`, `35f2205`, merge PR #1) |
| 2 | Núcleo web: pagos, membresías, reservas y administración | 29–31 ago | Migración de pagos, servicio MVI, modal QR, límite de reservas, asistencia, KPI y reportes (`8a9c5c2`, `62295b2`, `ee64fe6`, `a740811`, `9f4b229`, `b3ae826`) |
| 3 | App móvil — módulo 8 | 1–2 sep | Auth, registro, reservas en tiempo real y pase digital QR (`8dc7812`, `ebc3f62`) |
| 4 | Consolidación documental y hito 3 | 9–15 sep | Convenciones Git, stack, guía de agentes, `.gitignore` y requerimientos (`81f7bbc`, `4453536`, `5d839e3`) |
| 5 | Escáner nutricional con IA y visión | 22–29 sep | Escáner Gemini, MediaPipe local, detección de pose y contador de sentadillas (`d746e8d`, `659b6ae`, `00f3812`, `59cdc98`, `b0f3513`) |
| 6 | Gestión, POS y catálogo de ejercicios | 6–20 oct | Recepción/POS, validación de flexiones, seis ejercicios de pose y 120 ejercicios (`2560226`, `87813e2`, `d11ed6b`, `cfcb7e5`, `d2c4c51`) |
| 7 | Hito 4: seguimiento, energía, balance, proyección e IA | 16 oct–8 nov (importado el 3 nov) | 583 archivos y +49.920 líneas en `b59b3b8`; Jenkins (`5ef2883`) y diagnóstico de cámara (`e49d17d`) |
| 8 | Cuentas de staff, roles y panel administrativo/recepción | 16–17 nov | Cuentas, corrección de roles y entrega del panel (`b674e52`, `bfd6ce7`, `cfa9d4f`, merge PR #14) |
| 9 | Modelo predictivo de app, Grafana y auditoría de seguridad | 17–19 nov | **Sin commit**; fechas tomadas de los documentos `MODELO-PREDICTIVO-APP.md`, `GRAFANA-ADMIN.md` y `FALLOS-SEGURIDAD.md` |

### 3.3 Sprints documentados

| Documento | Fecha | Contenido |
|---|---|---|
| `ESTADO_SPRINTS.md` | 16 oct | 5 sprints: analizadores, rutinas, entrenador, nutrición y PWA |
| `docs/hito4/hito4-sprint7.md` | 22 oct | Evaluación offline DIETFITS; decisión de **no integrar** ese modelo |
| `docs/hito4/sprint-1.md` … `sprint-3.md` | 27 oct | Agente de seguimiento: primera iteración |
| `docs/hito4/sprint-4.md` … `sprint-7.md` | 3 nov | Nuevo agente: progreso, energía, balance y proyección |
| `docs/hito4/sprint-8.md` | 6 nov | Política de consentimiento y mantenimiento; IA sin activar |
| `docs/PLAN_MEJORA_PANEL_ADMIN_RECEPCION.md` | 16–17 nov | 7 fases de mejora del panel; cierre del Lote 5A |

`docs/hito4/hito4.md` indica explícitamente **«No fijar una duración de calendario sin acordarla»**. Por eso este cronograma usa fechas reales de commits y documentos en lugar de duraciones inventadas por sprint.

### 3.4 Observación sobre el estado actual

Los trabajos de los días 17–19 de noviembre (modelo predictivo, integración de Grafana y auditoría de seguridad) **no tienen commit**: están en el árbol local como archivos modificados y sin rastrear. Deben fecharse por documento y presentarse como entrega pendiente de consolidación, no atribuirse a un commit.

---

## 4. Marco propositivo — ingeniería del proyecto

### 4.1 Enunciado de la propuesta

Se propone **una plataforma única para administrar un gimnasio y atender al socio**, compuesta por:

1. Un **portal web responsive** con landing, registro, planes, horarios, reservas y pago con QR.
2. Una **app móvil Flutter** con pase digital y escáner QR para recepción.
3. Un **panel administrativo por roles** con asistencia, clientes, caja, POS, catálogo, reportes, finanzas y planes.
4. Un **módulo de entrenamiento con cámara** que cuenta repeticiones de 131 ejercicios sin enviar video.
5. Un **módulo de nutrición y progreso** con diario, balance energético y proyecciones explicables.
6. Una **capa analítica en Grafana** con ocho dashboards incrustados en las secciones del panel.

La propuesta privilegia tres decisiones de ingeniería: **autorización en servidor** (RLS y RPC), **IA explicable y acotada** (Ridge con prior, sin modelos opacos en producción) y **observabilidad separada** (Grafana de solo lectura).

### 4.2 Arquitectura general

| Capa | Ubicación | Responsabilidad |
|---|---|---|
| Presentación web | `frontend-web/src` | Interfaz React, contextos, hooks, servicios y analizadores |
| Presentación móvil | `mobile_app/lib` | Cliente Flutter para socios y recepción |
| Datos y reglas | `supabase/` | 24 migraciones, RLS, RPC, Edge Functions y roles |
| Analítica | `grafana/` | Datasource, 8 dashboards y arranque local |
| Conocimiento | `docs/`, `research/` | Requerimientos, arquitectura, auditorías y experimentos |

**Flujo de datos:** interfaz React/Flutter → cliente Supabase → PostgreSQL con RLS. Los cambios de cupo se difunden por Realtime. Las operaciones sensibles pasan por RPC que validan rol y propietario en servidor. Grafana consulta el mismo PostgreSQL con `grafana_reader` y pinta agregados; el frontend solo recibe un iframe.

### 4.3 Tecnologías de software

| Ámbito | Tecnología | Versión declarada |
|---|---|---|
| Web | React / react-dom | `^19.2.8` |
| Web | Vite | `^8.2.0` |
| Web | Tailwind CSS / plugin Vite | `^4.3.3` |
| Web | @vitejs/plugin-react | `^6.0.4` |
| Web | @supabase/supabase-js | `^2.112.3` |
| Web | @mediapipe/tasks-vision | `^1.0.1` |
| Web | lucide-react | `^1.32.0` |
| Web | oxlint / c8 / react-test-renderer | `^1.75.0` / `12.0.0` / `19.2.8` |
| Entorno | Node | `>=24.14.0 <25` |
| Móvil | Dart SDK | `^3.13.2` |
| Móvil | supabase_flutter / flutter_dotenv | `^2.17.2` / `^6.0.1` |
| Móvil | qr_flutter / mobile_scanner | `^4.1.0` / `^7.0.1` |
| Datos | PostgreSQL (Supabase), SQL/PLpgSQL | versión de servidor reportada al datasource: 1500 |
| Analítica | Grafana con datasource `postgres` (`ironforge-postgres`) | aprovisionado por YAML |
| CI | Jenkins (`Jenkinsfile`) | Node 24.14+ |

### 4.4 Hardware y requisitos de ejecución

El proyecto **no usa sensores externos**. El único hardware de entrada adicional es la **cámara**: webcam de escritorio o cámara de dispositivo móvil, accedida con `navigator.mediaDevices.getUserMedia`.

| Requisito | Valor / detalle |
|---|---|
| Contexto de ejecución | HTTPS o `localhost` (requisito de `getUserMedia`) |
| Cámara de escritorio | 1280 × 720 @ 30 fps |
| Móvil vertical | 480 × 640 @ 30 fps, `facingMode: 'user'` |
| Móvil horizontal | 640 × 480 @ 30 fps, `facingMode: 'environment'` |
| Procesamiento | MediaPipe/WASM con GPU preferente y fallback a CPU |
| Escáner nutricional | una JPEG reducida a 1024 px; el video no se envía |
| Entrenador de ejercicios | detección local; ningún frame sale del navegador |
| Liberación de recursos | cámara liberada al cerrar el modal, desmontar u ocultar la pestaña |
| Almacenamiento | objetivo <2 GB en dispositivo |

La calidad adaptativa degrada de 30 a 20 fps cuando la proporción de frames útiles baja de 0,8 y recupera un nivel cuando supera 0,45.

### 4.5 Base de datos

La carpeta `supabase/migrations` contiene **24 migraciones** ordenadas por fecha:

| Grupo | Migraciones | Contenido |
|---|---|---|
| Fundacionales | `20260820…01`–`04` | Esquema inicial (`plans`, `profiles`, `classes`, `bookings`), RLS, Realtime y datos semilla |
| Operación | `20260829…05`, `20261005…06`, `20261006…07` | Pagos, membresías, recepción/POS, administración y caja |
| Entrenamiento | `20261008…09`–`12`, `20261016…13`–`14` | Rutinas, asignaciones, sesiones, comidas e integración |
| Progreso | `20261022…15`–`19` | Perfil de progreso, pesajes, diario, energía, balance y proyecciones |
| Seguridad y trazabilidad | `20261027…20`–`21`, `20261103…22`–`23`, `20261106…24` | Auditoría de pesajes, trazabilidad, permisos graduados y consentimiento de investigación |

**Tablas principales.** Identidad y negocio: `profiles`, `plans`, `classes`, `bookings`, `memberships`. Operación: `payments`, `pos_products`, `pos_sales`, `pos_sale_items`, `operating_expenses`, `gym_attendance`, `cash_register_sessions`, `staff_accounts`, `gym_settings`. Entrenamiento: `routines`, `routine_exercises`, `routine_assignments`, `routine_sessions`. Nutrición y progreso: `meal_logs`, `progress_profiles`, `weight_goals`, `weight_logs`, `daily_tracking_status`, `energy_activity_annotations`, `daily_energy_estimates`, `progress_projections`. Trazabilidad: `weight_log_revisions`, `tracking_revisions`. Investigación: `weekly_research_consents`, `weekly_research_participants`, `weekly_research_entries`, `weekly_research_versions`.

**Datos de demostración.** Dos scripts incrementales y reversibles, con prefijos de ID distintos (`…8000-` y `…8001-`) y etiquetas `DEMO` / `DEMO2`, permiten exponer gráficas con historia sin tocar datos reales: **310 pagos, 418 ventas POS, 1012 asistencias** (952 permitidas y 45 denegadas en 90 días), **36 membresías** (18 activas), **80 cierres de caja** y **9 productos con stock bajo**.

### 4.6 Gráficos, interfaces estadísticos y reportes (Grafana)

Grafana se aprovisiona desde `grafana/provisioning` con el datasource `ironforge-postgres` (tipo `postgres`, modo `proxy`, SSL `require`, pooler de Supabase en el puerto 5432). El acceso de visualización usa el rol **`grafana_reader`**, con `GRANT SELECT` **por columna** y siete políticas `grafana_reader_select_*`. No tiene acceso a `profiles`, `auth.users` ni a datos personales. El embebido requiere `GF_SECURITY_ALLOW_EMBEDDING=true`; el acceso anónimo solo está habilitado en desarrollo local.

| Dashboard (UID) | Qué muestra |
|---|---|
| Resumen general (`ironforge-admin`) | 7 paneles: ingresos mensuales, ventas diarias, asistencias permitidas/denegadas, membresías por estado, socios activos por plan, últimos cierres y stock bajo |
| Ingresos (`ironforge-ingresos`) | Suma mensual de `payments` con `estado_pago='completado'`; 4 meses en datos demo |
| Ventas POS (`ironforge-ventas-pos`) | Suma diaria de `pos_sales`; 90 días y 18 ventas en últimas 24 h |
| Asistencias (`ironforge-asistencias`) | Ingresos permitidos frente a denegados por día |
| Membresías (`ironforge-membresias`) | Recuento por estado: 18 / 7 / 4 / 4 / 3 |
| Planes activos (`ironforge-planes`) | 2 paneles: socios activos por plan (7 / 6 / 5) y desglose por plan y estado (15 datos) |
| Caja (`ironforge-caja`) | Últimos 20 cierres con apertura, esperado, declarado y diferencia |
| Stock bajo (`ironforge-stock`) | Productos activos con `stock <= stock_minimo` |

**Integración en el panel.** `grafanaSectionMap.js` asigna un dashboard a cada sección: Dashboard y Reportes → resumen; Asistencia → asistencias; Clientes → membresías; Caja → caja; POS/Productos → stock; Finanzas → ingresos **y** ventas; Planes → planes; Métricas conserva el selector completo; Staff y Configuración no incrustan gráfico. Cada gráfico se abre a 90 días y ofrece **Recargar** y **Abrir en Grafana**; los controles nativos quedan debajo y siguen operativos.

**Corrección aplicada al cierre.** El panel «Distribución de planes activos» usaba un gráfico de pastel que, al incrustarse, dibujaba una sola porción aunque la consulta devolviera tres valores. Se sustituyó por barras —mismo tipo que ya funcionaba en Membresías— y se añadió el desglose por plan y estado. La corrección se aplicó también al resumen general.

### 4.7 Modelo predictivo e IA

| Modelo / método | Decisión | Evidencia |
|---|---|---|
| `observed-weekly-v2` | **Método operativo vigente** | Documentado en guion, guía de estudio y soluciones |
| `app-tracking-ridge-v1` | Ridge con prior fisiológico, **demostrativo**, no en producción | MAE prueba `0,0359 kg/semana`; MAE con solo previo `0,0061` |
| DIETFITS / `body-composition-teaching-v1` | **Descartado** | 609 participantes, MAE `0,5371 kg/mes`, R² `0,0035`, licencia "No License", sin horas de fuerza |
| NHANES 2017-2018 | **Evidencia y calibración**, no entrenamiento | 4.805 participantes, correlación `−0,0203`, 32 % de etiquetas cero |
| MLP | Descartada como modelo principal | Empeoró R² en peso (`−0,2858`) y masa magra (`−0,0871`) |

Lección documentada: *«la complejidad del modelo no compensa la ausencia de señal en los datos»* (`docs/ERRORES-MODELO.md`).

### 4.8 Seguridad y calidad

La auditoría de seguridad fue **de solo lectura**: documentó hallazgos sin corregirlos.

| Estado | Hallazgos |
|---|---|
| Resueltos | **P-01** precedencia del rol del JWT; **P-02** rol `trainer`; **P-26** constante `ADMIN_PASSWORD` eliminada |
| Abiertos | **S-01** JWT de empleado desactivado sigue válido; **S-02** recepción puede actualizar cualquier `profiles`; **S-03** socio puede insertar pago `completado`; **S-04** totales de caja editables fuera de RPC; **S-05** `VITE_GEMINI_API_KEY` expuesta en el bundle; **S-06** contraseñas débiles sin MFA; **S-07** alta de staff no atómica; **S-08** CORS `*` y autorización por correo en `manage-staff` |

Los archivos `.env`, `.env.local` y `.env.*.local` están ignorados; los `.env.example` solo contienen marcadores de posición. La service role key aparece únicamente en la Edge Function.

**Verificación local ejecutada para esta entrega:** `test:grafana` 14/14, `test:ci` **1046/1046**, `lint` sin errores (solo advertencias preexistentes) y `build` correcto. La documentación de Jenkins registra una ejecución histórica de 74 resultados aprobados y 0 fallidos.

---

## 5. Limitaciones y trabajo futuro

1. **Seguridad:** resolver S-01 a S-08, en particular la clave de Gemini expuesta y la validación de pagos y caja en servidor.
2. **Validación real:** ejecutar pruebas de RLS contra Supabase, validar los 131 analizadores con cámara física y realizar un piloto con socios.
3. **Datos:** confirmar la aplicación de las migraciones 15–24 en el entorno remoto y ampliar `weight_logs` reales para permitir un reentrenamiento supervisado.
4. **IA:** mantener el Ridge como demostración; no trasladar intervalos amplios (el intervalo conformal nominal del 90 % tuvo cobertura observada del 92,3 % pero anchura media de 14,36 kg) a fechas de meta con apariencia de precisión.
5. **Consolidación:** hacer commit de la entrega de modelo, Grafana y auditoría, que hoy solo existe en el árbol local.
6. **Pagos:** integrar una pasarela real para sustituir el flujo simulado.

---

## 6. Fuentes consultadas

- `README.md`, `docs/REQUERIMIENTOS.md`, `docs/ARQUITECTURA.md`, `docs/STACK.md`, `docs/AGENTS.md`
- `docs/hito4/hito4.md`, `docs/hito4/hito4-sprint*.md`, `docs/hito4/sprint-*.md`, `ESTADO_SPRINTS.md`, `AGENTE-HITO4.md`, `PROPUESTA-HITO4.md`
- `docs/MODELO-PREDICTIVO.md`, `docs/MODELO-PREDICTIVO-APP.md`, `docs/ERRORES-MODELO.md`, `docs/SOLUCIONES-MODELO.md`, `docs/INFORME-PROBLEMAS-SOLUCIONES.md`, `docs/GUIA-ESTUDIO-MODELO.md`, `docs/GUION-EXPOSICION-MODELO.md`
- `docs/FALLOS-SEGURIDAD.md`, `docs/GRAFANA-ADMIN.md`, `docs/PLAN_MEJORA_PANEL_ADMIN_RECEPCION.md`, `CI-JENKINS.md`
- `frontend-web/package.json`, `frontend-web/README.md`, `mobile_app/pubspec.yaml`
- `supabase/migrations/*.sql`, `supabase/grafana_reader_role.sql`, `supabase/grafana_reader_policies.sql`, `supabase/demo-grafana-data*.sql`
- `grafana/provisioning/**`, `grafana/dashboards/*.json`
- `DIAGNOSTICO-CAMARA-SPRINT-0.md`, `REVISION-VISIBILIDAD-CAMARA.md`, `REVISION-UMBRALES-ANGULARES.md`, `REVISION-ENCUADRE-CAMARA.md`
- Historial Git: `git log --all --date=short`
