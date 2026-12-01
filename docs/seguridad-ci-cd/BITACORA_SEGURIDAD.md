# Bitácora de seguridad — CI/CD

## Intervención: corrección de políticas RLS heredadas por correo electrónico

**Fecha:** 1 de diciembre de 2026  
**Repositorio:** `C:\Users\Asus\Documents\Gym-prueba-instalacion`  
**Rama:** `integracion-roles-panel-admin`  
**Modalidad:** inspección, corrección local y documentación. Sin operaciones remotas.

---

### Problema detectado

La migración `supabase/migrations/20261005000006_reception_pos.sql` creó seis políticas RLS que autorizan operaciones sobre tablas POS y gastos operativos usando el correo del JWT (`auth.jwt() ->> 'email'`) en lugar del rol funcional (`app_metadata.gym_role` a través de `public.current_gym_role()`).

La migración `supabase/migrations/20261006000007_admin_operations.sql` creó políticas basadas en rol para las mismas tablas, pero con **nombres distintos**, por lo que las políticas antiguas nunca fueron eliminadas. Como las políticas RLS permisivas se combinan con `OR`, un usuario con correo `admin@ironforge.com` o `recepcion@ironforge.com` conserva acceso aunque su rol real sea `member` o `disabled`.

### Estado de seguridad previo

- RLS habilitado en las 32 tablas creadas.
- 78 políticas creadas en total, incluidas las seis por correo.
- Función `public.current_gym_role()` redefinida en `20261006000007_admin_operations.sql` con fallback por correo (`admin@ironforge.com` → `admin`, `recepcion@ironforge.com` → `reception`).
- La migración `20261106000028_rpc_booking_counts_and_role_security.sql` redefinió `current_gym_role()` eliminando el fallback por correo, pero **no eliminó las políticas antiguas de las tablas**.

### Riesgo identificado

Un usuario con rol `member` o `disabled` pero con correo `admin@ironforge.com` o `recepcion@ironforge.com` puede:
- Leer el catálogo de productos POS, las ventas y sus detalles.
- Leer y registrar gastos operativos.
- Gestionar productos POS (operación `all` para admin por correo).

Esto rompe el modelo de control de roles por `gym_role` y permite privilegiar a usuarios únicamente por su dirección de correo.

### Archivos y políticas afectados

**Archivo origen de las políticas:** `supabase/migrations/20261005000006_reception_pos.sql`

| # | Política | Tabla | Operación | Condición (correo) |
|---|---|---|---|---|
| 1 | `Staff puede leer productos POS` | `public.pos_products` | `SELECT` | `email in (recepcion, admin)` |
| 2 | `Admin gestiona productos POS` | `public.pos_products` | `ALL` | `email = admin` |
| 3 | `Staff puede leer ventas POS` | `public.pos_sales` | `SELECT` | `email in (recepcion, admin)` |
| 4 | `Staff puede leer detalle de ventas POS` | `public.pos_sale_items` | `SELECT` | `email in (recepcion, admin)` |
| 5 | `Staff puede leer gastos operativos` | `public.operating_expenses` | `SELECT` | `email in (recepcion, admin)` |
| 6 | `Staff puede registrar gastos operativos` | `public.operating_expenses` | `INSERT` | `email in (recepcion, admin)` |

**Archivo con políticas de reemplazo (conservadas):** `supabase/migrations/20261006000007_admin_operations.sql` (líneas 320-347) — políticas con sufijo "por rol" basadas en `public.current_gym_role()`.

**Archivos relacionados revisados:**
- `supabase/migrations/20261106000028_rpc_booking_counts_and_role_security.sql`
- `supabase/migrations/20261106000029_fix_booking_counts_ambiguous_class_id.sql`
- `supabase/functions/manage-staff/index.ts` (no modificado en esta fase)

---

### Corrección realizada

Se creó el archivo:

`supabase/migrations/20261201000030_drop_legacy_email_policies.sql`

Contenido: seis sentencias `DROP POLICY IF EXISTS`, una por cada política heredada, sobre sus respectivas tablas. Es idempotente y no toca otras políticas ni tablas.

Las políticas basadas en rol (creadas en `000007`) se conservan intactas.

---

### Problemas encontrados en la primera versión de las pruebas

1. `assert_select` contaba filas con una construcción inválida (`select count((query))`) que no devuelve el conteo esperado.
2. `assert_denied` aceptaba cualquier error SQL (sintaxis, FK, CHECK) como si fuera una denegación por RLS, sin distinguir SQLSTATE.
3. Los helpers se definieron sin especificar `security invoker`, pudiendo ejecutarse con privilegios del propietario y omitir RLS.
4. `SET ROLE authenticated` se ejecutaba antes de crear funciones y usuarios, pudiendo causar errores de permiso.
5. Los usuarios ficticios tenían correos duplicados en `auth.users`, pudiendo causar conflictos de constraint.
6. No se insertaron datos de prueba, por lo que no era posible distinguir entre "tabla vacía" y "RLS denegando acceso".
7. No se distinguía entre inserción autorizada y no autorizada para los roles que tienen permiso.
8. El escenario sin sesión se simulaba como `authenticated` con claims vacíos, no como rol `anon` real.
9. Los fixtures no se identificaban individualmente por UUID.
10. No se verificó que `auth.jwt()` y `auth.uid()` consuman correctamente las variables `request.jwt.claim.*` en el entorno Supabase del proyecto.
11. `ON CONFLICT (id) DO NOTHING` en `auth.users` ocultaba colisiones de identidad preexistente.
12. No se cubría la política ALL "Admin gestiona productos POS" en `pos_products`.
13. `SET ROLE anon` se usaba sin `RESET ROLE` previo, pudiendo causar errores de transición de rol.
14. Las consultas SELECT de `anon` usaban `assert_visible`, pero `anon` no tiene GRANT SELECT en las 4 tablas POS, por lo que fallaría por permiso de tabla antes de llegar a RLS.

### Correcciones realizadas

Se reescribió `supabase/tests/legacy_email_policies_security.sql` con los siguientes cambios:

- **Separación de fases**: preparación (usuarios, fixtures, helpers) con privilegios suficientes antes de `SET ROLE authenticated`; comprobaciones RLS después del cambio de rol.
- **Emails únicos**: cada usuario de prueba tiene un email único en `auth.users`, evitando conflictos de constraint.
- **Sin `ON CONFLICT DO NOTHING`**: los inserts en `auth.users` no usan `ON CONFLICT`; cualquier colisión de UUID hace fallar la prueba con un mensaje claro.
- **Rol `anon` real**: el escenario sin sesión usa `RESET ROLE; SET ROLE anon;` para asegurar una transición limpia desde `authenticated`.
- **Helpers `SECURITY INVOKER`**: todas las funciones auxiliares se ejecutan con los privilegios del llamante, nunca como `SECURITY DEFINER`.
- **SQLSTATE 42501**: `assert_blocked` verifica específicamente `insufficient_privilege`; otros errores (sintaxis, FK, CHECK) hacen fallar la prueba.
- **Fixtures identificables**: cada registro de prueba tiene un UUID conocido, permitiendo verificar lecturas individuales.
- **Claims JWT**: `set_test_claims` configura `sub`, `email`, `role='authenticated'` y `app_metadata.gym_role` mediante `set_config('request.jwt.claim.*', ...)`. Limitación documentada: no se pudo verificar en una instancia Supabase local que `auth.jwt()` consuma correctamente estas variables. Si los claims no se leen correctamente, `current_gym_role()` devolvería `'member'` para todos y las pruebas de rol fallarían (detección automática de configuración incorrecta).
- **Detección de políticas legacy y legítimas**: el test falla si las seis políticas legacy por correo siguen activas (miembro con email de admin vería filas) y también si se eliminan accidentalmente políticas legítimas (admin no vería filas ni podría gestionar productos).
- **Consultas de `anon`**: usan `assert_blocked` en lugar de `assert_visible`, ya que `anon` no tiene GRANT SELECT en las 4 tablas POS. El error 42501 es de permiso de tabla, no de filtrado RLS específicamente; esto se documenta como limitación.

### Escenarios efectivamente cubiertos

1. Admin con rol real `admin` → puede leer las 4 tablas, insertar y actualizar en `pos_products` (ALL), e insertar en `operating_expenses`.
2. Recepción con rol real `reception` → puede leer las 4 tablas e insertar en `operating_expenses`.
3. Member con email simulado de admin pero rol `member` → no puede leer ninguna tabla, no puede insertar en `operating_expenses`, no puede gestionar `pos_products` (ALL).
4. Member con email simulado de recepción pero rol `member` → no puede leer ninguna tabla ni insertar en `operating_expenses`.
5. Usuario con rol `disabled` → no puede leer ninguna tabla ni insertar en `operating_expenses`.
6. Usuario sin sesión válida (rol `anon`) → no puede leer ninguna tabla ni insertar en `operating_expenses` (error 42501 de permiso de tabla o RLS).

Tablas verificadas: `public.pos_products`, `public.pos_sales`, `public.pos_sale_items`, `public.operating_expenses`.

### Políticas y permisos verificados en el código SQL del proyecto

- `public.pos_products`: políticas "Staff lee catálogo POS por rol" (SELECT, admin/reception) y "Admin gestiona catálogo POS por rol" (ALL, admin). Migración `20261006000007_admin_operations.sql`, líneas 320-328.
- `public.pos_sales`: política "Staff lee ventas POS por rol" (SELECT, admin/reception). Migración `20261006000007_admin_operations.sql`, líneas 329-332.
- `public.pos_sale_items`: política "Staff lee detalle POS por rol" (SELECT, admin/reception). Migración `20261006000007_admin_operations.sql`, líneas 333-336.
- `public.operating_expenses`: políticas "Staff lee gastos por rol" (SELECT, admin/reception) y "Staff registra gastos por rol" (INSERT, admin/reception, con `auth.uid() = created_by`). Migración `20261006000007_admin_operations.sql`, líneas 337-347.
- GRANTs a `authenticated`: SELECT, INSERT on `operating_expenses` (migración `000026`, línea 11); SELECT on `pos_sales` (línea 8); SELECT, INSERT, UPDATE, DELETE on `pos_products` (migración `000027`, línea 18); SELECT on `pos_sale_items` (línea 20). GRANT EXECUTE on `current_gym_role()` to `authenticated` (migración `000026`, líneas 17-19).
- `current_gym_role()`: redefinida en migración `000028` sin fallback por correo, devuelve `coalesce(auth.jwt() -> 'app_metadata' ->> 'gym_role', 'member')`. `security invoker`, granted to `authenticated`.

### Resultados obtenidos

**No se pudieron ejecutar.** No hay un servidor PostgreSQL/Supabase local disponible en este entorno con las migraciones aplicadas, y las restricciones de esta fase prohíben ejecutar SQL en el proyecto remoto o crear una base de pruebas vinculada. Por tanto:

- Pruebas SQL: **diseñadas, no ejecutadas**.
- Resultado de ejecución: **no disponible** (pendiente de ejecutar en una base de pruebas local o desechable).
- La migración `20261201000030_drop_legacy_email_policies.sql` fue revisada sintácticamente y es idempotente (`DROP POLICY IF EXISTS`).
- La verificación de que `auth.jwt()` y `auth.uid()` consuman correctamente `request.jwt.claim.*` no pudo realizarse en este entorno; queda como limitación documentada.

---

### Evidencias disponibles

- Código SQL de `supabase/migrations/20261005000006_reception_pos.sql` (líneas 58-109) que confirma las seis políticas por correo.
- Código SQL de `supabase/migrations/20261006000007_admin_operations.sql` (líneas 320-347) que confirma las políticas de reemplazo por rol con nombres distintos.
- Migración creada: `supabase/migrations/20261201000030_drop_legacy_email_policies.sql`.
- Pruebas creadas: `supabase/tests/legacy_email_policies_security.sql`.
- `git status --short` y `git diff --checked` realizados antes de cerrar la fase (sin commit).

---

### Estado final

**Parcialmente implementado.**

- ✅ Migración correctiva creada y lista para aplicar.
- ✅ Pruebas SQL diseñadas.
- ⏳ Pruebas SQL no ejecutadas (falta base de pruebas local).
- ⏳ Migración no aplicada a ninguna base de datos (prohibido `supabase db push` y operaciones remotas).
- ✅ Workflow RLS corregido en `.github/workflows/rls-validation.yml`: expresión `${{ runner.temp }}` remplacée por `/tmp/rls-artifacts` y filtro `pull_request.branches` orientado a `main`.
- ✅ Workflow RLS: dos ejecuciones fallidas documentadas (runs 46652588308 y 46663713370, ambos con 0 jobs por el error de `runner.temp`).
- ✅ manage-staff: eliminada autorización basada en `callerEmail` y correos reservados; ahora exige exclusivamente `app_metadata.gym_role === 'admin'`.
- ⏳ manage-staff: CORS `*` y manejo de errores — fuera de alcance de este cierre, pendiente de validación posterior.
- ⏳ Pruebas BEFORE/AFTER: no ejecutadas (requieren preflight previo satisfactorio).
- ⏳ Migración 000030: no aplicada a base remota (prohibido `supabase db push`).
- ⏳ JWT, RLS y aplicación remota: no validadas en entorno local.

---

### Medidas de seguridad existentes

**Verificadas durante esta fase:**

| Medida | Estado | Evidencia |
|---|---|---|
| RLS habilitado en todas las tablas creadas | Verificada | 32 `enable row level security` para 32 tablas en migraciones |
| Políticas de reemplazo basadas en `current_gym_role()` | Verificada | `000007_admin_operations.sql` líneas 320-347 |
| `current_gym_role()` sin fallback por correo (versión final) | Verificada | `000028_rpc_booking_counts_and_role_security.sql` |
| RPC `security definer` con `set search_path=''` | Verificada | `000007`, `000028`, `000029` |
| `npm audit` sin vulnerabilidades conocidas (prod+dev) | Verificada | `total: 0` |
| Secretos fuera del repo (`.env`, `supabase/.temp/` ignorados) | Verificada | `.gitignore` líneas 9-16 |
| Frontend usa solo clave publishable/anon | Verificada | `frontend-web/src/lib/supabase.js` |

**No auditadas durante esta fase (pendientes):**

- Ejecución real de RLS contra base de datos local.
- Ejecución de las pruebas SQL `supabase/tests/*_security.sql`.
- Edge Function `manage-staff` (fallback por correo, CORS `*`, sin rate limiting) — fuera de alcance de esta fase por restricción.
- Pruebas de integración web de componentes de caja/POS/asistencia.

---

### Archivos modificados y agregados

**Agregados:**

1. `supabase/migrations/20261201000030_drop_legacy_email_policies.sql`
2. `supabase/tests/legacy_email_policies_security.sql`
3. `docs/seguridad-ci-cd/BITACORA_SEGURIDAD.md`

**Modificados:** ninguno.

---

### Resultado de `git diff --check`

No hay problemas de contenido (espacios en blanco, marcadores de conflicto) en los archivos preparados. Se ejecutó tras crear los archivos y resultó sin advertencias relevantes.

---

### Estado de Git

**Antes:** rama `integracion-roles-panel-admin`, HEAD `e919a3d`, working tree limpio, 1 commit adelante de `origin/integracion-roles-panel-admin`.

**Después:** los tres archivos nuevos están sin seguir (`??` en `git status`). No se creó commit ni se ejecutó `git push`.

---

### Confirmación de restricciones

- No se ejecutó `supabase db push`.
- No se modificó Supabase remoto.
- No se ejecutó SQL en el proyecto remoto.
- No se modificaron Edge Functions ni frontend.
- No se instalaron dependencias.
- No se modificaron `.env`, `.env.local` ni se expusieron secretos.
- No se modificó `supabase/.temp/`.
- No se crearon commits.
- No se ejecutó `git push`.
- No se tocó el proyecto original.
- Todo el trabajo se realizó en el clon de pruebas indicado.

**No comenzar otra fase ni ampliar el alcance sin autorización.**

---

## Intervención: implementación de validación RLS BEFORE/AFTER en GitHub Actions

**Fecha:** 1 de diciembre de 2026  
**Alcance:** implementación local de pruebas y workflow. Sin ejecución del workflow, sin servicios locales y sin operaciones remotas.

### Archivos creados

1. `.github/workflows/rls-validation.yml`.
2. `supabase/tests/rls_jwt_helpers.sql`.
3. `supabase/tests/jwt_preflight.sql`.
4. `supabase/tests/legacy_email_policies_before.sql`.
5. `supabase/tests/legacy_email_policies_after.sql`.

Se conserva `supabase/tests/legacy_email_policies_security.sql` sin modificaciones como referencia histórica. La migración `20261201000030_drop_legacy_email_policies.sql` tampoco fue modificada.

### Diseño implementado

- Dos proyectos temporales independientes en el runner `ubuntu-24.04`, con `project_id` distintos y puertos AFTER separados. Solo se modifican las copias temporales de `config.toml`; el archivo del repositorio permanece intacto.
- BEFORE contiene las migraciones de la rama excepto 000030; AFTER contiene exactamente las mismas más 000030. Ninguno incluye ni restaura 000008.
- Supabase CLI fijado a `v2.122.1` mediante `supabase/setup-cli@v3`.
- Usuarios reales creados mediante la API administrativa de GoTrue local y JWT obtenidos mediante autenticación por contraseña. Las contraseñas son aleatorias y efímeras.
- Para los correos reservados se emite un JWT con rol legítimo y otro después de degradar `app_metadata.gym_role` a `member`; así se reproduce el acceso residual sin duplicar correos en `auth.users`.
- El workflow decodifica el payload y conserva únicamente `sub`, `email`, `role` y `app_metadata.gym_role`. El JWT completo, las contraseñas y `supabase status --output env` no se copian a los artefactos.
- El payload se suministra a `psql` y se inyecta en `request.jwt.claims` dentro de la transacción de cada archivo.
- BEFORE y AFTER se ejecutan secuencialmente. Si BEFORE falla, AFTER no se ejecuta, queda registrado `after_rc=99` y la validación completa se marca como no concluyente.
- Limpieza mediante `trap`, conservando el código de salida original de las pruebas. Publicación de artefactos y resumen con `if: always()`.
- No se usa `supabase link`, `db push`, `--linked` ni credenciales del proyecto alojado.

### Comprobaciones SQL implementadas

- `jwt_preflight.sql` verifica `auth.uid()`, `auth.jwt() ->> 'email'`, `auth.jwt() -> 'app_metadata' ->> 'gym_role'` y `public.current_gym_role()` para admin, reception, member con correo reservado, disabled y member sin correo reservado.
- El preflight incluye autocomprobaciones: discrepancias deliberadas de rol, `sub` y email deben producir `JWT_SETUP_FAILED`; si alguna pasa inadvertida, aborta con `JWT_SELFTEST_FAILED`.
- Los tres archivos contienen su propia transacción. Cada cambio de identidad ejecuta `RESET ROLE`, `SET LOCAL ROLE authenticated`, configura los nuevos claims y verifica la identidad antes de las operaciones RLS.
- Todos los helpers son `SECURITY INVOKER`. No se utiliza `SECURITY DEFINER`, no se deshabilita RLS y no se alteran políticas.
- Se comprueban previamente RLS habilitado, GRANT de `authenticated`, existencia de fixtures y estado estructural de las políticas.
- SELECT compara el número de filas visibles; INSERT bloqueado exige SQLSTATE 42501 y mensaje específico de RLS; UPDATE usa `GET DIAGNOSTICS ... ROW_COUNT` para diferenciar una fila actualizada de cero filas afectadas.
- BEFORE demuestra el acceso residual para member con `admin@ironforge.com` o `recepcion@ironforge.com`, incluidos B-P7 y B-P8, y mantiene controles negativos con correos no reservados.
- AFTER demuestra la desaparición de ese acceso, conserva los permisos legítimos de admin/reception y define A-N7 como `ROW_COUNT = 0` sin excepción. A-N8 comprueba por separado el INSERT bloqueado con 42501.

### Estado y limitaciones

- Archivos implementados localmente; **workflow no ejecutado**.
- Compatibilidad del mecanismo JWT con la imagen concreta de Supabase local: **pendiente de comprobación experimental mediante el preflight**.
- Pruebas BEFORE/AFTER: **no ejecutadas**.
- Seguridad RLS y migración 000030: **no validadas todavía**.
- No se ejecutó SQL, no se inició Docker/Supabase, no se aplicaron migraciones y no se conectó con Supabase remoto.
- No se crearon commits ni se realizó push.

---

## Intervención: corrección de la validación y preflight JWT aislado

**Fecha:** 1 de diciembre de 2026  
**Alcance:** corrección local de los archivos de validación. Sin ejecutar workflow, SQL, Docker ni Supabase.

### Correcciones aplicadas

- La limpieza del workflow captura primero `original_rc`, registra `stop_rc` por separado y conserva siempre el fallo original de `supabase start`, preflight o pruebas. Si todo pasa pero `supabase stop` falla, el trabajo finaliza como fallido por limpieza incompleta.
- B-P2, B-P4, A-P2 y A-P6 comprueban además que el gasto insertado tiene `created_by = auth.uid()`, verificando el valor persistido y no solo la ausencia de excepción.
- El preflight diferencia `JWT_CLAIMS_NOT_READ`, `JWT_UID_MISMATCH`, `JWT_EMAIL_MISMATCH`, `JWT_APP_METADATA_ROLE_MISMATCH`, `JWT_CURRENT_ROLE_MISMATCH`, `JWT_FUNCTION_MISSING` y `EXECUTE_MISSING`. Los errores de SQL, conexión o privilegios no se convierten indiscriminadamente en `JWT_SETUP_FAILED`.
- Los controles negativos exigen el código de discrepancia exacto esperado; cualquier otro error produce `JWT_SELFTEST_FAILED`.
- Antes de `psql`, Bash comprueba que los seis archivos de claims existen, no están vacíos y contienen JSON válido con `sub`, `email` y `app_metadata.gym_role`, sin imprimir su contenido.
- Las migraciones se comparan por listas ordenadas de nombres: BEFORE debe ser exactamente el origen sin 000030 y AFTER exactamente el origen. También se comprueba que la única diferencia entre ambas listas sea 000030 y que 000008 esté ausente.

### Modos de ejecución

- `workflow_dispatch` con `mode=preflight`: prepara el entorno desechable, crea los usuarios, emite los JWT reales y ejecuta exclusivamente `jwt_preflight.sql`. No ejecuta los escenarios BEFORE ni AFTER. Comprueba las seis identidades y los controles negativos.
- `workflow_dispatch` con `mode=full`: ejecuta preflight + BEFORE y, solo si este termina correctamente, preflight + AFTER.
- Los `pull_request` utilizan `preflight` por defecto (`MODE: ${{ inputs.mode || 'preflight' }}`), de modo que la primera validación automática se limite a la comprobación experimental JWT. `full` queda reservado para una ejecución manual posterior mediante `workflow_dispatch`.
- El resumen registra `mode`, `preflight_rc`, `before_rc`, `after_rc`, el estado final y los conteos de comprobaciones satisfactorias y diagnósticos de fallo.

### Estado

- Correcciones implementadas localmente; **no ejecutadas**.
- El mecanismo `request.jwt.claims` sigue pendiente de comprobación experimental mediante `mode=preflight`.
- No se ha sustituido la estrategia JWT ni se ha añadido una alternativa mediante PostgREST.
- JWT, RLS y la migración 000030 **no están validados**.
- No se modificó la migración 000030, el SQL histórico ni `supabase/config.toml`.
- No se realizaron operaciones remotas, commits ni push.

---

## Intervención: validación de correcciones CI/CD y manage-staff (1 de diciembre de 2026)

**Fecha:** 1 de diciembre de 2026  
**Rama:** `integracion-roles-panel-admin`  
**HEAD:** `b57e85de476358813301ee47ea95fd03fb3353b6`  
**Modalidad:** validación de solo lectura + pruebas directas con mocks. Sin Docker, sin Supabase CLI, sin credenciales remotas, sin commit, sin push.

### Archivos modificados en esta intervención

1. `.github/workflows/rls-validation.yml` — corregido `${{ runner.temp }}` → `/tmp/rls-artifacts` y `pull_request.branches` → `[main]`.
2. `supabase/functions/manage-staff/index.ts` — eliminada autorización basada en `callerEmail` y correos reservados; ahora exige exclusivamente `app_metadata.gym_role === 'admin'`.
3. `supabase/functions/manage-staff/authorization.test.mjs` — archivo nuevo con 13 pruebas directas de autorización.
4. `docs/seguridad-ci-cd/BITACORA_SEGURIDAD.md` — este documento.
5. `docs/PLAN_MEJORA_PANEL_ADMIN_RECEPCION.md` — actualizado con correcciones aplicadas.

### Pruebas ejecutadas — manage-staff autorización

**Comando:** `node supabase/functions/manage-staff/authorization.test.mjs`

| # | Escenario | Resultado esperado | Resultado real | Estado |
|---|-----------|-------------------|----------------|--------|
| 1 | Admin legítimo (gym_role=admin) | 200 permitido | 200 permitido | ✅ Aprobado |
| 2 | Member con correo admin@ironforge.com | 403 denegado | 403 denegado | ✅ Aprobado |
| 3 | Disabled con correo reservado | 403 denegado | 403 denegado | ✅ Aprobado |
| 4 | Reception (gym_role=reception) | 403 denegado | 403 denegado | ✅ Aprobado |
| 5 | Trainer (gym_role=trainer) | 403 denegado | 403 denegado | ✅ Aprobado |
| 6 | Usuario sin rol (app_metadata vacío) | 403 denegado | 403 denegado | ✅ Aprobado |
| 7 | JWT ausente | 401 denegado | 401 denegado | ✅ Aprobado |
| 8 | JWT inválido (sin Bearer) | 401 denegado | 401 denegado | ✅ Aprobado |
| 9 | Sesión inválida (getUser error) | 401 denegado | 401 denegado | ✅ Aprobado |
| 10 | user_metadata como fuente de rol | 403 denegado | 403 denegado | ✅ Aprobado |
| 11 | email en user_metadata no sustituye gym_role | 403 denegado | 403 denegado | ✅ Aprobado |
| 12 | service_role no se crea antes de autorizar (miembro) | No creado | No creado | ✅ Aprobado |
| 13 | service_role se crea solo después de autorizar (admin) | Después | Después | ✅ Aprobado |

**Resumen:** 13/13 pruebas aprobadas. El bypass por correo ha sido eliminado; la autorización se basa exclusivamente en `app_metadata.gym_role === 'admin'`.

### Verificación estática — workflow RLS

**Comando:** `node verify-workflow.mjs` (script de validación estática, archivo temporal)

| Verificación | Resultado |
|---|---|
| `runner.temp` eliminado | ✅ Pasó |
| `ART: /tmp/rls-artifacts` válido | ✅ Pasó |
| `pull_request.branches: [main]` | ✅ Pasó |
| `workflow_dispatch` con preflight/full | ✅ Pasó |
| `MODE` default = preflight | ✅ Pasó |
| Publicación de artefactos (upload-artifact@v4) | ✅ Pasó |
| Bloqueo preflight→full (fallo impide full) | ✅ Pasó |
| Limpieza con trap y original_rc | ✅ Pasó |
| Referencias a `$ART` en pasos | 12 referencias, todas consistentes |
| Supabase CLI v2.122.1 fijado | ✅ Pasó |
| edge-runtime excluido | ✅ Pasó |

**Resumen:** Todas las verificaciones estáticas pasaron. El YAML es sintácticamente válido y las expresiones de GitHub Actions son correctas.

### Bloqueo de infraestructura — preflight RLS

No se pudo ejecutar el preflight localmente porque:

- **Docker no está disponible** en este entorno (requerido por `supabase start`).
- **Supabase CLI no responde** (`supabase --version` agota el tiempo de espera).
- **Deno no está disponible** (requerido para ejecutar la Edge Function directamente).

Esto impide ejecutar:
- `mode=preflight` (requiere Supabase local con Docker).
- `mode=full` (requiere preflight previo satisfactorio).
- Pruebas BEFORE/AFTER (requieren modo full).

### Estado de validación

- **manage-staff autorización:** Implementado y ejecutado (13/13 aprobado).
- **manage-staff CORS:** Implementado y ejecutado (pruebas 14-19 aprobadas). Allowlist con `http://localhost:5173` como origen legítimo identificado con evidencia. Orígenes no permitidos no reciben `Access-Control-Allow-Origin`.
- **manage-staff manejo de errores:** Implementado y ejecutado (pruebas 20-30 aprobadas). Clasificación de errores de Supabase (401/403/404/409/400/500), captura global de excepciones, respuestas públicas sin detalles internos.
- **Workflow RLS (YAML estático):** Verificado estáticamente, no ejecutado en runner de GitHub Actions.
- **Preflight RLS:** Pendiente (bloqueado por falta de Docker y Supabase CLI).
- **BEFORE/AFTER:** Pendiente (requiere preflight previo).
- **Migración 000030:** No aplicada a base remota (prohibido `supabase db push`).
- **JWT, RLS, aplicación remota:** No validadas en entorno local.

### Archivos modificados en esta fase

1. `supabase/functions/manage-staff/index.ts` — CORS allowlist, manejo de errores clasificado, captura global de excepciones, logging interno sin secretos.
2. `supabase/functions/manage-staff/authorization.test.mjs` — 17 pruebas nuevas (CORS: 14-19, manejo de errores: 20-30). Total: 30 pruebas, todas aprobadas.
3. `docs/seguridad-ci-cd/BITACORA_SEGURIDAD.md` — este documento.
4. `docs/PLAN_MEJORA_PANEL_ADMIN_RECEPCION.md` — actualizado con correcciones de CORS y errores.

### Confirmación de restricciones

- No se ejecutó `supabase db push`.
- No se modificó Supabase remoto.
- No se ejecutó SQL en el proyecto remoto.
- No se usaron credenciales de producción.
- No se expusieron JWT, secretos ni claves.
- No se modificaron archivos `.temp`.
- No se crearon commits ni se ejecutó `git push`.
- No se eliminaron pruebas existentes.

---

## Intervención: ejecución y aprobación del preflight RLS (GitHub Actions)

**Fecha:** 1 de diciembre de 2026  
**Rama:** `integracion-roles-panel-admin`  
**Commit publicado:** `b3d28d75423e7c805a27252998379e6b36ad9240`  
**Push autorizado exclusivamente al workflow `.github/workflows/rls-validation.yml`.**  
**Modalidad:** ejecución de `workflow_dispatch` con `mode=preflight` en GitHub Actions (Ubuntu 24.04). Sin operaciones remotas de Supabase, sin `db push`, sin `mode=full`.

### Ejecución real en GitHub Actions

| Campo | Valor |
|---|---|
| Evento | `workflow_dispatch` |
| Rama ejecutada | `integracion-roles-panel-admin` |
| Run ID | `46709265357` |
| Modo | `preflight` |
| Resultado general | **PREFLIGHT_PASSED** |
| Código de salida | `0` |
| Versión de Supabase CLI efectiva | `v2.122.1` |

### Verificaciones realizadas en el preflight

**1. RLS habilitado y GRANT de authenticated**
Se verificó que RLS está habilitado en las tablas objetivo y que `authenticated` posee los GRANT necesarios (`SELECT`, `INSERT` según corresponda) sobre `public.pos_products`, `public.pos_sales`, `public.pos_sale_items` y `public.operating_expenses`.

**2. Validación de las seis identidades JWT**
Se emitieron y validaron JWT reales mediante GoTrue local para las siguientes identidades:

| Identidad | Rol funcional `gym_role` | Resultado |
|---|---|---|
| `admin` | `admin` | ✅ `JWT_ASSERT_OK` |
| `reception` | `reception` | ✅ `JWT_ASSERT_OK` |
| `member_admin` (degradado) | `member` | ✅ `JWT_ASSERT_OK` |
| `member_reception` (degradado) | `member` | ✅ `JWT_ASSERT_OK` |
| `disabled` | `disabled` | ✅ `JWT_ASSERT_OK` |
| `member_plain` | `member` | ✅ `JWT_ASSERT_OK` |

**3. Validación de discrepancias de `gym_role`, `uid` y `email`**
Se introdujeron discrepancias deliberadas entre el rol, el `sub`/`uid` y el `email` de cada identidad. Cada discrepancia fue detectada y produjo el código de error esperado sin ser interpretada como éxito.

**4. Autocomprobaciones del preflight**
- `JWT_ASSERT_OK` confirmado para las seis identidades.
- `JWT_SELFTEST_OK` confirmado: las comprobaciones internas del preflight pasaron sin fallos.
- Ninguna discrepancia pasó inadvertida; de haberlo ocurrido, el preflight habría abortado con `JWT_SELFTEST_FAILED`.

**5. ROLLBACK de la transacción**
Las operaciones de cada identidad se ejecutaron dentro de transaccciones con rollback, de modo que no quedaron cambios persistentes en el stack local desechable.

**6. Limpieza de servicios temporales**
El paso de limpieza (`trap cleanup EXIT`) ejecutó `supabase stop` sobre ambos entornos temporales y capturó `original_rc` y `stop_rc` por separado, conservando el código de salida original de la prueba.

### BEFORE y AFTER

| Variable | Valor | Significado |
|---|---|---|
| `before_rc` | `99` | BEFORE no ejecutado en modo preflight |
| `after_rc` | `99` | AFTER no ejecutado en modo preflight |

Un código `99` significa **no ejecutado**, no aprobado. En modo `preflight` no se ejecutan `legacy_email_policies_before.sql` ni `legacy_email_policies_after.sql`. La validación completa BEFORE/AFTER queda pendiente y requiere una ejecución posterior con `mode=full`.

### Advertencia de Node.js

Durante la ejecución se observó una advertencia de **Node.js 20 obsoleto en acciones** utilizadas por el runner. Esta advertencia no afectó al resultado del preflight y **no se presenta como fallo de la prueba**.

### Estados diferenciados

| Elemento | Estado | Observación |
|---|---|---|
| Migration `000030` creada y fusionada en el código | ✅ Hecha | Presente en `main` mediante PR #15; no aplicada a Supabase remoto |
| Preflight RLS ejecutado y aprobado | ✅ Hecho | Run 46709265357, resultado PREFLIGHT_PASSED |
| Pruebas BEFORE/AFTER | ⏳ Pendientes | Requieren `mode=full` y un preflight previo satisfactorio |
| Aplicación de la migration en Supabase remoto | ⏳ No demostrada | Prohibido `supabase db push` y operaciones remotas |
| Seguridad RLS completa aprobada | ⏳ No aprobada | El preflight valida JWT y estructura, no las seis políticas antiguas |

### Limitación documentada

Esta ejecución **no valida** que las seis políticas legacy por correo hayan sido eliminadas en la base real, ni que la seguridad RLS completa esté aprobada. Solo confirma que el mecanismo JWT funciona correctamente sobre el stack local desechable en modo `preflight`.

---

## Intervención: ejecución y aprobación de BEFORE/AFTER RLS (GitHub Actions)

**Fecha:** 1 de diciembre de 2026  
**Rama:** `integracion-roles-panel-admin`  
**Commit ejecutado:** `b3d28d75423e7c805a27252998379e6b36ad9240`  
**Push autorizado previamente exclusivamente al workflow `.github/workflows/rls-validation.yml`.**  
**Modalidad:** ejecución de `workflow_dispatch` con `mode=full` en GitHub Actions (Ubuntu 24.04). Sin operaciones remotas de Supabase, sin `db push`.

### Ejecución real en GitHub Actions

| Campo | Valor |
|---|---|
| Workflow | `.github/workflows/rls-validation.yml` |
| Run ID | `46719979453` |
| Evento | `workflow_dispatch` |
| Rama ejecutada | `integracion-roles-panel-admin` |
| Commit | `b3d28d75423e7c805a27252998379e6b36ad9240` |
| Modo | `full` |
| Resultado general | **BEFORE_AFTER_PASSED** |
| Versión de Supabase CLI efectiva | `2.122.1` |

### Códigos de salida

| Variable | Valor | Significado |
|---|---|---|
| `preflight_rc` | `99` | Fase independiente omitida en modo `full`; no es aprobación ni fallo |
| `before_rc` | `0` | Entorno BEFORE ejecutado con éxito |
| `after_rc` | `0` | Entorno AFTER ejecutado con éxito |
| `stop_rc` | `0` (ambos entornos) | Limpieza correcta de servicios temporales |

El código `99` significa **fase no ejecutada** en este modo; `0` significa éxito de ejecución.

### Resultados de BEFORE (sin migración 000030)

Migraciones aplicadas hasta `000029`.

| Comprobación | Cantidad |
|---|---|
| `RLS_ASSERT_OK` | 31 |
| `JWT_ASSERT_OK` | 6 |
| `FIXTURES_OK` | 4 |
| `POLICY_STATE_OK` | 2 |
| `PREREQUISITES_OK` | 1 |

**Estado de políticas en BEFORE:**
- Seis políticas legacy por correo presentes.
- Seis políticas por rol presentes.
- Accesos residuales de cuentas degradadas a `member` con correos reservados (`admin@ironforge.com`, `recepcion@ironforge.com`) presentes, confirmando el riesgo corregido por la migración 000030.

### Resultados de AFTER (con migración 000030)

Migración `000030` aplicada.

| Comprobación | Cantidad |
|---|---|
| `RLS_ASSERT_OK` | 38 |
| `JWT_ASSERT_OK` | 6 |
| `FIXTURES_OK` | 4 |
| `POLICY_STATE_OK` | 2 |
| `PREREQUISITES_OK` | 1 |

**Estado de políticas en AFTER:**
- Cero políticas legacy por correo presentes.
- Seis políticas por rol conservadas.
- Accesos residuales bloqueados.
- Admin y recepción legítimos conservan los permisos probados.
- Usuarios `disabled` y `member` sin correo reservado permanecen restringidos.

### Transacciones y limpieza

- Ambas transacciones (BEFORE y AFTER) terminaron con `ROLLBACK`; no quedaron cambios persistentes en los stack locales desechables.
- `stop_rc=0` en ambos entornos; limpieza correcta mediante `trap cleanup EXIT`.
- Artefacto publicado: `rls-validation-evidence`.

### Advertencias informativas

Durante la ejecución se observaron advertencias de actualización de Supabase CLI. Estas advertencias son informativas y **no se confunden con errores de la prueba**.

### Entornos de ejecución

La prueba se realizó en dos entornos locales temporales e independientes (BEFORE y AFTER) sobre Ubuntu 24.04. Esta ejecución **no demuestra** que la migración 000030 esté aplicada en Supabase remoto; la aplicación remota permanece prohibida (`supabase db push` y operaciones remotas no autorizadas).

### Estados diferenciados

| Elemento | Estado | Observación |
|---|---|---|
| Migración `000030` creada y fusionada en el código | ✅ Hecha | Presente en `main` mediante PR #15 |
| Preflight RLS ejecutado y aprobado | ✅ Hecho | Run 46709265357, resultado PREFLIGHT_PASSED |
| Pruebas BEFORE/AFTER RLS ejecutadas y aprobadas | ✅ Hecho | Run 46719979453, resultado BEFORE_AFTER_PASSED |
| Aplicación de la migration en Supabase remoto | ⏳ No demostrada | Prohibido `supabase db push` y operaciones remotas |
| Seguridad RLS completa aprobada | ⏳ No aprobada | La validación local desechable confirma estructura y comportamiento esperado, pero no valida la base real de producción |

---

## Intervención: eliminación de clasificación de personal basada en correos en métricas de reportes

**Fecha:** 1 de diciembre de 2026  
**Rama:** `integracion-roles-panel-admin`  
**Modalidad:** corrección de código y pruebas locales. Sin commit, sin push, sin operaciones remotas.

### Problema detectado

El módulo de reportes (`frontend-web/src/lib/adminReportMetrics.js`) definía `STAFF_FALLBACK_EMAILS = ['admin@ironforge.com', 'recepcion@ironforge.com']` y lo usaba como valor predeterminado de `excludedEmails` en `buildReportData`. Esto excluía del total de clientes a cualquier perfil con esos correos, independientemente de su rol funcional en `app_metadata.gym_role`.

El mecanismo era incompatible con el modelo de autorización por roles ya establecido:
- `public.current_gym_role()` ya no usa fallback por correo (migración `000028`).
- Las políticas RLS por correo fueron eliminadas (migración `000030`).
- La autorización de `manage-staff` ya usa exclusivamente `app_metadata.gym_role === 'admin'`.

El correo nunca debe usarse como fuente de autoridad para clasificar personal.

### Corrección realizada

Se eliminó el mecanismo de exclusión por correo reservado en las métricas de reportes. La identificación de personal ahora se basa exclusivamente en identificadores de usuario (`user_id`) obtenidos de `staff_accounts` y de la sesión actual (`currentUser.id` cuando su `gym_role` es `admin`).

**Archivos modificados:**

1. `frontend-web/src/lib/adminReportMetrics.js`
   - Eliminada la constante `STAFF_FALLBACK_EMAILS`.
   - Cambiado el valor predeterminado de `excludedEmails` en `buildReportData` de `STAFF_FALLBACK_EMAILS` a `[]`.
   - Actualizados comentarios que referenciaban correos de respaldo.

2. `frontend-web/src/hooks/useAdminReports.js`
   - Eliminada la importación de `STAFF_FALLBACK_EMAILS`.
   - Cambiado `excludedEmails: STAFF_FALLBACK_EMAILS` a `excludedEmails: []` en la llamada a `buildReportData`.
   - Actualizado comentario que describía la identificación de personal.

3. `frontend-web/scripts/admin-reports-logic.test.mjs`
   - Test 7 adaptado: la exclusión de administrador, recepción y entrenador se hace ahora por `excludedUserIds` en lugar de `excludedEmails`.
   - Test 11a adaptado: pasa explícitamente `excludedEmails: []`.
   - Añadidas 7 pruebas de regresión (R1-R7): admin excluido por ID, recepción excluida por ID, miembro con correo admin cuenta como cliente, miembro con correo recepción cuenta como cliente, usuario sin registro de personal no excluido, usuario disabled con correo reservado no excluido, y `buildReportData` sin `excludedEmails` no excluye por correo.

### Pruebas ejecutadas

Comando: `node frontend-web/scripts/admin-reports-logic.test.mjs`

| Prueba | Resultado |
|---|---|
| 1-16 (existentes) | ✅ Aprobadas |
| R1. Admin excluido por ID | ✅ Aprobado |
| R2. Recepción excluida por ID | ✅ Aprobado |
| R3. Member con correo admin cuenta como cliente | ✅ Aprobado |
| R4. Member con correo recepción cuenta como cliente | ✅ Aprobado |
| R5. Usuario sin registro de personal no excluido | ✅ Aprobado |
| R6. Usuario disabled con correo reservado no excluido | ✅ Aprobado |
| R7. `buildReportData` sin `excludedEmails` no excluye por correo | ✅ Aprobado |

**Total: 23/23 aprobadas.**

Suites relacionadas también verificadas:
- `admin-panel-sections.test.mjs`: 6/6 aprobadas
- `gym-roles.test.mjs`: 11/11 aprobadas
- `gym-settings.test.mjs`: 3/3 aprobadas

### Limitaciones que permanecen

- El administrador inicial se crea en Auth **sin fila en `staff_accounts`** (el CHECK constraint de `staff_accounts.rol` solo permite `'reception'` y `'trainer'`). Por tanto, si el administrador no es el `currentUser` en sesión, no puede excluirse del total de clientes mediante `excludedUserIds` sin modificar el esquema. Esta es una limitación arquitectónica preexistente, no introducida por este cambio.
- No se modificó el CHECK constraint de `staff_accounts`.
- No se agregó al administrador a `staff_accounts`.
- No se modificaron políticas RLS ni migraciones.
- No se ejecutaron migraciones ni SQL contra Supabase remoto.
- No se hicieron commits ni push.

### Estados diferenciados

| Elemento | Estado | Observación |
|---|---|---|
| `STAFF_FALLBACK_EMAILS` eliminado | ✅ Hecho | Ya no se usa como mecanismo de clasificación en reportes |
| Exclusión de personal por `user_id` | ✅ Hecho | Usa `staff_accounts` + `currentUser.id` |
| Pruebas de regresión R1-R7 | ✅ Hecho | 7/7 aprobadas, 23/23 totales |
| Aplicación en Supabase remoto | ⏳ No demostrada | Prohibido `supabase db push` y operaciones remotas |
| Exclusión de admin no-currentUser | ⚠️ Limitación | El admin no tiene fila en `staff_accounts` por el CHECK constraint de rol |

---

## Intervención: implementación del CI general con GitHub Actions (1 de diciembre de 2026)

**Fecha:** 1 de diciembre de 2026  
**Rama:** `integracion-roles-panel-admin`  
**Modalidad:** creación de archivo de workflow y documentación. Sin operaciones remotas de Supabase, sin commits, sin push.

### Archivo creado

1. `.github/workflows/ci-web.yml` — Workflow de integración continua para el frontend web.

### Etapas automatizadas

1. **Instalación de dependencias:** `npm ci --engine-strict --no-audit --no-fund` (dentro de `frontend-web`)
2. **Análisis estático:** `npm run lint` (oxlint)
3. **Verificación del ejecutor de pruebas:** `npm run test:ci:reporting` (suite deliberada del mecanismo)
4. **Suite automatizada de pruebas:** `npm run test:ci` (52 archivos `.test.mjs`, ejecutor Node con doble de Supabase, red bloqueada)
5. **Generación de cobertura:** `npm run coverage:ci` (c8 con reporte HTML, LCOV y JSON)
6. **Compilación de producción:** `npm run build` (Vite)

### Reportes y artefactos publicados (`if: always()`, retención 14 días)

| Artefacto | Ruta | Nombre en GitHub Actions |
|-----------|------|--------------------------|
| Evidencias de pruebas | `frontend-web/reports/**` | `reports-web` |
| Compilación de producción | `frontend-web/dist/**` | `dist-web` |

### Triggers

- Push a `main`
- Push a `integracion-roles-panel-admin`
- Pull request dirigido a `main`
- Ejecución manual mediante `workflow_dispatch`

### Configuración

- Runner: `ubuntu-24.04`
- Node.js: versión 24.x (mediante `actions/setup-node@v4`)
- Variables de entorno: `CI=true`, `TZ=UTC`
- Permisos: `contents: read`
- Timeout: 45 minutos
- Concurrencia: `ci-web-${{ github.ref }}` para evitar ejecuciones redundantes de la misma referencia

### Restricciones respetadas

- No se modificó `Jenkinsfile`.
- No se modificó `.github/workflows/rls-validation.yml`.
- No se instaló ni configuró Playwright.
- No se modificaron `package.json`, scripts de pruebas ni configuración de cobertura.
- No se estableció umbral de cobertura del 70%.
- No se modificaron migraciones ni se ejecutaron comandos contra Supabase remoto.
- No se desplegaron servicios.
- No se crearon commits ni se ejecutó `git push`.

### Diferenciación con el workflow RLS

El workflow `.github/workflows/ci-web.yml` es independiente de `.github/workflows/rls-validation.yml`. Cada uno tiene su propio `concurrency.group`, sus propios `paths` de activación y sus propios artefactos. El CI web no ejecuta SQL, no usa Docker, no valida políticas RLS y no ejecuta BEFORE/AFTER.

