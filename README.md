# IronForge Gym — Sistema de Gestión y Portal de Reservas

Aplicación web completa para la gestión integral de un gimnasio y portal interactivo para socios, desarrollada como solución al pliego de 15 requerimientos del sistema de gimnasio.

---

## 🛠️ Stack Tecnológico & Arquitectura

- **Frontend Web:** React (Vite) + Tailwind CSS
- **Base de Datos & Auth:** Supabase (PostgreSQL, Row Level Security, Realtime)
- **Gestión de Estado & Iconos:** Lucide React / React Context API
- **Despliegue Web:** Netlify
- **Aplicación Móvil:** Flutter (Dart) para Android / iOS

---

## 🚀 Requerimientos y Funcionalidades Implementadas

### Portal Público & Cliente

1. **Página Principal (Hero):** Banner con slogan, botones de acción rápida (*Inscribirme*, *Ver planes*) y navegación fluida.
2. **Sección de Servicios:** Catálogo con imágenes, descripciones y horarios para Musculación, CrossFit, Yoga, Zumba, Funcional, Spinning, etc.
3. **Planes de Membresía:** Comparativa de tarifas (Básico, Completo, Premium) en Bolivianos (Bs.).
4. **Registro de Clientes:** Formulario validado para captura de datos personales, CI, contacto de emergencia y plan inicial.
5. **Matriz de Horarios:** Vista semanal interactiva de clases con capacidad máxima y contador de cupos disponibles en tiempo real.
6. **Sistema de Reservas:** Flujo de reserva con validación de sesión y vista "Mis Reservas" con opción de cancelación.
7. **Perfil de Entrenadores:** Galería con especialidades, experiencia y horarios asignados.
8. **Contacto:** Formulario de mensajes, datos de ubicación, WhatsApp y redes sociales.

### Panel Administrativo (Admin Dashboard)

9. **Dashboard General:** Métricas clave en tiempo real (clientes activos, membresías por vencer, ingresos del mes, clases del día).
10. **Gestión de Clientes (CRUD):** Registro, edición, baja y control de estado de membresías (Activa, Por Vencer, Vencida).
11. **Gestión de Membresías y Planes:** Creación y modificación de precios, duración y estado activo/inactivo de planes.
12. **Control de Asistencia:** Buscador por CI o nombre para registro de ingreso rápido en recepción.
13. **Registro de Pagos:** Módulo de cobros que soporta QR, Efectivo, Transferencia y Tarjeta.
14. **Reportes y Analíticas:** Filtros por fecha y tipo de reporte (ingresos, asistencias, clases más concurridas).
15. **Seguridad y Roles:** Autenticación con Supabase, control de acceso por roles (Cliente, Recepción, Admin) y manejo seguro de sesiones mediante modales.

---

## 💻 Instalación y Configuración Local

Esta guía permite que cualquier compañero clone el repositorio, configure **su propio** proyecto Supabase, inicialice las cuentas del personal y ejecute el proyecto desde cero.

> **Importante:** cada compañero debe crear y usar su propio proyecto Supabase, con sus propias credenciales. No se debe reutilizar el Project Ref ni las claves del proyecto de pruebas del propietario.

### 1. Requisitos Previos

| Herramienta | Versión / requisito | Propósito |
|---|---|---|
| **Node.js** | `>=24.14.0 <25` (definido en `frontend-web/package.json`) | Ejecutar Vite, las pruebas y el inicializador de personal |
| **npm** | Incluido con Node.js | Instalar dependencias y ejecutar scripts |
| **Git** | Cualquier versión estable | Clonar el repositorio |
| **Supabase CLI** | Versión estable reciente | Vincular el proyecto y aplicar migraciones |
| **Cuenta Supabase** | Gratuita o de pago | Crear el proyecto de base de datos y autenticación |
| **Flutter / Dart** | Dart SDK `^3.13.2` (definido en `mobile_app/pubspec.yaml`; solo para la app móvil) | Compilar y ejecutar `mobile_app/` |

Verifica las versiones instaladas:

```powershell
node --version
npm --version
git --version
supabase --version
```

Si no tienes Supabase CLI, instálala según la [documentación oficial](https://supabase.com/docs/guides/cli). También puedes ejecutar los comandos de esta guía con `npx supabase` en lugar de `supabase`.

### 2. Clonar el Repositorio

```powershell
git clone https://github.com/Nano3559/Gym.git
cd Gym
```

### 3. Crear y Vincular un Proyecto Supabase Propio

1. Inicia sesión en [Supabase](https://supabase.com) y crea un **nuevo proyecto**.
2. Anota el **Project Ref** de tu proyecto. Aparece en la URL del panel: `https://supabase.com/dashboard/project/<TU_PROJECT_REF>`.
3. Guarda la contraseña de la base de datos que definiste al crear el proyecto; la CLI puede solicitarla al vincular o al aplicar migraciones.
4. Desde la raíz del repositorio, autentica la CLI y vincula tu proyecto:

```powershell
supabase login
supabase link --project-ref TU_PROJECT_REF
```

5. Aplica todas las migraciones versionadas en tu proyecto:

```powershell
supabase db push --remote --yes
```

La última migración del repositorio es:

```text
20261106000029_fix_booking_counts_ambiguous_class_id.sql
```

> Esta rama contiene **28 archivos de migración**. La numeración `000008` no está presente: corresponde a una migración legada de `origin/panelAdmin` que no forma parte del esquema actual y no es necesaria para un clon limpio.

6. Comprueba que no queden migraciones pendientes:

```powershell
supabase migration list --remote
```

> **Nota:** las migraciones aplicadas en Supabase, las versionadas en Git y las publicadas en GitHub son estados independientes. Un clon limpio debe aplicar las migraciones con `supabase db push --remote --yes` en **su propio** proyecto.

> **No modifiques migraciones ya aplicadas.** Cualquier corrección debe ir en una migración nueva con timestamp posterior.

### 4. Configurar `supabase/.env.local`

Crea el archivo `supabase/.env.local` (dentro de la carpeta `supabase/`). Este archivo es **exclusivo del inicializador de personal**, no se versiona y **no sustituye** las variables del frontend.

Contenido ilustrativo (reemplaza cada valor por los de tu propio proyecto):

```dotenv
SUPABASE_URL=https://TU_PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=TU_CLAVE_PRIVADA_DE_SERVICE_ROLE
SUPABASE_PROJECT_REF=TU_PROJECT_REF
STAFF_INIT_ACKNOWLEDGE_NON_ATOMIC=yes
```

| Variable | De dónde obtenerla |
|---|---|
| `SUPABASE_URL` | Panel de Supabase → **Project Settings → API → Project URL**. Debe ser `https://<TU_PROJECT_REF>.supabase.co`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Panel de Supabase → **Project Settings → API → service_role key**. Es una credencial privada de alto privilegio. |
| `SUPABASE_PROJECT_REF` | Identificador de tu proyecto (el mismo usado en `supabase link`). |
| `STAFF_INIT_ACKNOWLEDGE_NON_ATOMIC` | Debe ser exactamente `yes`. Reconoce que la creación en Supabase Auth y la fila en `staff_accounts` no son atómicas. |

> **ADVERTENCIA:** `SUPABASE_SERVICE_ROLE_KEY` omite las políticas RLS. Nunca debe copiarse al frontend, publicarse en GitHub, incluirse en capturas ni enviarse a otros compañeros. Si se filtra, rótala inmediatamente en el panel de Supabase.

> El inicializador valida que el host de `SUPABASE_URL` coincida con `SUPABASE_PROJECT_REF`. Si no coinciden, se detiene antes de escribir.

### 5. Configurar el Entorno del Frontend

El frontend usa la clave **publicable/anon** y **nunca** la `service_role`.

Desde `frontend-web/`, copia la plantilla de la raíz y edítala:

```powershell
cd frontend-web
Copy-Item ..\.env.example .env
```

Contenido mínimo de `frontend-web/.env`:

```dotenv
VITE_SUPABASE_URL=https://TU_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=TU_CLAVE_PUBLISHABLE_ANON
# Opcional: escáner nutricional con IA
VITE_GEMINI_API_KEY=TU_CLAVE_DE_GEMINI
```

| Variable | Uso |
|---|---|
| `VITE_SUPABASE_URL` | URL de tu proyecto Supabase. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Clave publicable/anon de Supabase. Es segura para el navegador; RLS sigue protegiendo los datos. |
| `VITE_GEMINI_API_KEY` | Opcional. La usa el escáner nutricional (`frontend-web/src/services/geminiClient.js`). Sin ella, esa función queda deshabilitada. |

El cliente se inicializa en `frontend-web/src/lib/supabase.js`. Si faltan `VITE_SUPABASE_URL` o `VITE_SUPABASE_PUBLISHABLE_KEY`, `isSupabaseConfigured` es `false` y la aplicación no conecta con Supabase (la landing puede seguir funcionando con datos locales).

> **Nunca** pongas `SUPABASE_SERVICE_ROLE_KEY` en `frontend-web/.env` ni en ninguna variable `VITE_*`. Vite expone las variables `VITE_*` en el bundle del navegador.

`frontend-web/.env` está excluido por `frontend-web/.gitignore`. Vite también carga `frontend-web/.env.local` si prefieres usar ese nombre; ambos están ignorados.

### 6. Instalar Dependencias y Ejecutar el Frontend

```powershell
cd frontend-web
npm install
npm run dev
```

La aplicación web estará disponible en `http://localhost:5173`.

Scripts principales definidos en `frontend-web/package.json`:

| Script | Propósito |
|---|---|
| `npm run dev` | Servidor de desarrollo con Vite. |
| `npm run build` | Construcción de producción en `dist/`. |
| `npm run preview` | Sirve localmente la construcción de producción. |
| `npm run lint` | Análisis estático con `oxlint`. |
| `npm test` | Suite de pruebas del frontend. |
| `npm run setup:staff` | Inicializador de cuentas de administrador y recepción. |

### 7. Inicializar las Cuentas de Personal

Las cuentas de administrador y recepción no se crean con el registro público de socios. Se provisionan con el script `supabase/scripts/initialize-staff.mjs`.

**Antes de ejecutar:**

1. Aplica todas las migraciones en tu proyecto Supabase (sección 3).
2. Instala las dependencias del frontend (`cd frontend-web && npm install`).
3. Crea `supabase/.env.local` con las cuatro variables de la sección 4.
4. Abre una **terminal real e interactiva** (PowerShell, CMD o terminal integrada de tu editor). El script necesita una TTY para ocultar la contraseña; no funciona en entornos sin terminal interactiva.

**Ejecución:**

```powershell
cd frontend-web
npm run setup:staff
```

El script:

- Crea la cuenta **administrador** `admin@ironforge.com` con `app_metadata.gym_role = 'admin'`. No crea fila en `staff_accounts`.
- Crea la cuenta **recepción** `recepcion@ironforge.com` con `app_metadata.gym_role = 'reception'` y una fila en `staff_accounts` (`rol = 'reception'`, `activo = true`).
- Solicita las contraseñas de forma interactiva y oculta la entrada. Cada contraseña debe tener al menos **8 caracteres** y se confirma antes de continuar.
- No sobrescribe cuentas existentes ni cambia contraseñas o roles de cuentas preexistentes.
- Se detiene si encuentra un rol distinto, una cuenta desactivada o un registro de personal incoherente.

**Recomendaciones:**

- No compartas las contraseñas entre compañeros ni las incluyas en documentación, capturas o commits.
- Si necesitas volver a ejecutar el script, revisa primero el estado de las cuentas en **Supabase → Authentication → Users** y en la tabla `staff_accounts`. El script bloqueará conflictos en lugar de modificarlos.
- El rol viaja en el JWT (`app_metadata.gym_role`). Si asignaste el rol después de iniciar sesión, cierra sesión y vuelve a entrar para refrescar el token.

### 8. App Móvil (Opcional)

La app Flutter usa su propio archivo `mobile_app/.env` con la clave anon/publicable:

```powershell
cd mobile_app
flutter pub get
Copy-Item .env.example .env
flutter run
```

Contenido de `mobile_app/.env`:

```dotenv
SUPABASE_URL=https://TU_PROJECT_REF.supabase.co
SUPABASE_ANON_KEY=TU_CLAVE_ANON_PUBLISHABLE
```

`mobile_app/.env` está excluido por `mobile_app/.gitignore`. Nunca uses la `service_role` en la app móvil.

### 9. Orden Recomendado para un Compañero Nuevo

1. Clonar el repositorio.
2. Verificar Node.js `>=24.14.0 <25` y la Supabase CLI.
3. Crear un proyecto Supabase propio.
4. Ejecutar `supabase login` y `supabase link --project-ref TU_PROJECT_REF`.
5. Aplicar migraciones con `supabase db push --remote --yes`.
6. Crear `supabase/.env.local` con las variables privadas del inicializador.
7. Crear `frontend-web/.env` con `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`.
8. Instalar dependencias y ejecutar `npm run setup:staff` desde `frontend-web` en una terminal interactiva.
9. Ejecutar `npm run dev` y abrir `http://localhost:5173`.

---

## 🔒 Seguridad y GitHub

El repositorio está preparado para no publicar credenciales:

- `.env`, `.env.local`, `.env.*.local` y `supabase/.env.local` están excluidos por `.gitignore`.
- `frontend-web/.env` está excluido por `frontend-web/.gitignore`.
- `mobile_app/.env` está excluido por `mobile_app/.gitignore`.
- `supabase/.temp/` está excluido por `.gitignore`. Contiene el estado local de la CLI (proyecto vinculado, versiones y pooler); cada compañero genera el suyo con `supabase link`.
- `.env.example` contiene únicamente nombres de variables y valores ilustrativos, nunca secretos reales.
- `supabase/config.toml` no contiene credenciales; solo configuración local de la CLI.
- La `service_role key` nunca debe llegar al frontend, a la app móvil ni al repositorio.

Si falta una regla en `.gitignore`, añade únicamente la necesaria y verifica con `git check-ignore -v <ruta>`.

---

## 📋 Archivos de Entorno y Estado Local

| Archivo | Para qué sirve | Variables / contenido | ¿Se versiona? |
|---|---|---|---|
| `frontend-web/.env` | Frontend web (Vite) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_GEMINI_API_KEY` (opcional) | No |
| `supabase/.env.local` | Solo el inicializador de personal | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PROJECT_REF`, `STAFF_INIT_ACKNOWLEDGE_NON_ATOMIC` | No |
| `mobile_app/.env` | App Flutter | `SUPABASE_URL`, `SUPABASE_ANON_KEY` | No |
| `supabase/.temp/` | Estado local de Supabase CLI | Project Ref vinculado, versiones, pooler | No |
| `.env.example` | Plantilla de ejemplo | Nombres de variables y valores ficticios | Sí |
| `supabase/config.toml` | Configuración local de Supabase CLI | Puertos, versiones y ajustes locales; sin claves | Sí |

---

## ❓ Problemas Frecuentes

| Problema | Causa probable | Solución |
|---|---|---|
| `permission denied for table ...` en el panel | Faltan migraciones o GRANTs | Ejecuta `supabase db push --remote --yes` y verifica con `supabase migration list --remote`. |
| `column reference "class_id" is ambiguous` en el Dashboard | La migración `000029` no está aplicada | Aplica `20261106000029_fix_booking_counts_ambiguous_class_id.sql` con `supabase db push --remote --yes`. |
| `Cannot find project ref` | El proyecto no está vinculado | Ejecuta `supabase link --project-ref TU_PROJECT_REF` desde la raíz. |
| `npm run setup:staff` no solicita contraseñas o falla por TTY | No hay terminal interactiva | Ejecútalo desde PowerShell, CMD o la terminal integrada del editor; no desde un proceso sin TTY. |
| `Faltan variables de entorno obligatorias` al inicializar | `supabase/.env.local` incompleto o mal ubicado | Crea `supabase/.env.local` (dentro de `supabase/`) con las cuatro variables. |
| `SUPABASE_URL no corresponde al SUPABASE_PROJECT_REF` | La URL y el Project Ref no coinciden | Usa `https://<TU_PROJECT_REF>.supabase.co` y el mismo Ref en ambas variables. |
| El rol admin/recepción no se reconoce | `app_metadata.gym_role` ausente o JWT antiguo | Verifica el usuario en Supabase Auth y cierra/abre sesión para refrescar el JWT. |
| El frontend no conecta con Supabase | Faltan variables `VITE_*` o el servidor no se reinició | Revisa `frontend-web/.env`, reinicia `npm run dev` y confirma que las variables empiezan con `VITE_`. |
| `supabase: command not found` | La CLI no está instalada o no está en el PATH | Instálala según la documentación oficial o usa `npx supabase`. |
| Error de versión de Node.js | Versión fuera del rango soportado | Usa Node.js `>=24.14.0 <25`. |
| El inicializador bloquea una cuenta | Rol distinto, cuenta desactivada o registro incoherente | Revisa **Authentication → Users** y `staff_accounts`; no fuerces cambios desde el script. |

---

## 📚 Documentación Adicional

- `docs/ARQUITECTURA.md` — arquitectura general.
- `docs/MODULO2.md` — portal del cliente y reservas.
- `docs/DIAGNOSTICO_PANEL_ADMIN.md` — diagnóstico del panel administrativo.
- `docs/REQUERIMIENTOS.md` — pliego de requerimientos.
- `supabase/migrations/` — migraciones de esta rama (28 archivos; última: `000029`). La numeración `000008` no forma parte de esta rama: corresponde a una migración legada de `origin/panelAdmin` que no se usa en el esquema actual.
- `supabase/scripts/initialize-staff.mjs` — inicializador de cuentas de personal.
