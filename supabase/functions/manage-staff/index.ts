import { createClient } from 'jsr:@supabase/supabase-js@2'

// --- Configuración de CORS -------------------------------------------------
// Los orígenes legítimos se declaran explícitamente. Nunca se refleja
// automáticamente cualquier Origin recibido.
//
// Origen identificado con evidencia:
//   - http://localhost:5173  (supabase/config.toml: site_url +
//     additional_redirect_urls; puerto por defecto del servidor Vite)
//
// Orígenes adicionales pueden agregarse mediante la variable de entorno
// ALLOWED_ORIGINS (lista separada por comas), por ejemplo:
//   ALLOWED_ORIGINS="http://localhost:5173,https://app.ironforge.example.com"
function parseAllowedOrigins() {
  const env = Deno.env.get('ALLOWED_ORIGINS')
  const configured = env
    ? env.split(',').map((o) => o.trim()).filter(Boolean)
    : []
  const defaults = ['http://localhost:5173']
  // Combinar sin duplicados; los configurados por entorno tienen prioridad.
  return [...new Set([...configured, ...defaults])]
}

const ALLOWED_ORIGINS = parseAllowedOrigins()

function corsHeadersFor(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
    headers['Vary'] = 'Origin'
  }
  // Si el origen no está en la allowlist, no se envía
  // Access-Control-Allow-Origin; el navegador bloqueará la respuesta.
  return headers
}

const DEFAULT_CORS_HEADERS = corsHeadersFor(null)

// --- Utilidades de respuesta ----------------------------------------------

function json(
  status: number,
  body: Record<string, unknown>,
  origin: string | null = null,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeadersFor(origin), 'Content-Type': 'application/json' },
  })
}

function errorResponse(
  status: number,
  error: string,
  origin: string | null = null,
) {
  return json(status, { error }, origin)
}

// --- Logging interno (sin secretos ni datos personales) -------------------

function logInternal(message: string, context?: Record<string, unknown>) {
  const entry = {
    timestamp: new Date().toISOString(),
    message,
    ...(context ? { context } : {}),
  }
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(entry))
}

// --- Manejo de errores de Supabase ----------------------------------------

// Clasifica errores de Supabase Auth/DB en códigos HTTP públicos sin
// exponer mensajes internos ni claves.
function classifySupabaseError(
  error: { message?: string; code?: string; status?: number } | null,
): { status: number; publicMessage: string } {
  if (!error) {
    return { status: 500, publicMessage: 'Internal error' }
  }

  const message = String(error.message || '')
  const code = String(error.code || '')

  // Errores de autenticación / sesión
  if (
    code === 'invalid_credentials' ||
    code === 'email_not_confirmed' ||
    code === 'weak_password' ||
    message.toLowerCase().includes('invalid login') ||
    message.toLowerCase().includes('email not confirmed')
  ) {
    return { status: 401, publicMessage: 'Invalid session' }
  }

  // Errores de autorización / permisos
  if (
    code === 'insufficient_privileges' ||
    code === '403' ||
    message.toLowerCase().includes('insufficient_privileges') ||
    message.toLowerCase().includes('not authorized') ||
    message.toLowerCase().includes('forbidden')
  ) {
    return { status: 403, publicMessage: 'Forbidden' }
  }

  // Recurso no encontrado
  if (
    code === 'not_found' ||
    code === 'PGRST116' ||
    message.toLowerCase().includes('not found') ||
    message.toLowerCase().includes('no rows')
  ) {
    return { status: 404, publicMessage: 'Not found' }
  }

  // Conflictos (duplicados, restricciones únicas)
  if (
    code === '23505' || // unique_violation
    code === '409' ||
    message.toLowerCase().includes('already exists') ||
    message.toLowerCase().includes('duplicate')
  ) {
    return { status: 409, publicMessage: 'Conflict' }
  }

  // Errores de validación de entrada
  if (
    code === '400' ||
    code === 'PGRST203' ||
    message.toLowerCase().includes('validation') ||
    message.toLowerCase().includes('invalid')
  ) {
    return { status: 400, publicMessage: 'Invalid request' }
  }

  // Cualquier otro error de Supabase → 500 genérico sin filtrar internos
  return { status: 500, publicMessage: 'Internal error' }
}

// --- Handler principal -----------------------------------------------------

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('Origin')

  // --- Preflight OPTIONS ---------------------------------------------------
  if (request.method === 'OPTIONS') {
    // OPTIONS siempre responde 204 con CORS si el origen está permitido;
    // si no, responde 204 sin Access-Control-Allow-Origin (navegador bloquea).
    if (origin && ALLOWED_ORIGINS.includes(origin)) {
      return new Response(null, {
        status: 204,
        headers: corsHeadersFor(origin),
      })
    }
    return new Response(null, {
      status: 204,
      headers: DEFAULT_CORS_HEADERS,
    })
  }

  if (request.method !== 'POST') {
    return errorResponse(405, 'Method not allowed', origin)
  }

  try {
    // --- Verificación de sesión y autenticación ----------------------------
    const authorization = request.headers.get('Authorization')
    if (!authorization?.startsWith('Bearer ')) {
      return errorResponse(401, 'Unauthorized', origin)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      logInternal('missing_supabase_configuration', { hasUrl: !!supabaseUrl })
      return errorResponse(500, 'Missing Supabase function configuration', origin)
    }

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: callerData, error: callerError } = await callerClient.auth.getUser()
    if (callerError || !callerData.user) {
      return errorResponse(401, 'Invalid session', origin)
    }

    // --- Autorización exclusiva por rol funcional --------------------------
    const callerRole = callerData.user.app_metadata?.gym_role
    if (callerRole !== 'admin') {
      logInternal('staff_management_denied', {
        userId: callerData.user.id,
        role: String(callerRole),
      })
      return errorResponse(403, 'Only administrators can manage staff', origin)
    }

    // --- Lectura y validación del cuerpo -----------------------------------
    let body: {
      action?: string
      userId?: string
      email?: string
      password?: string
      nombre?: string
      rol?: 'reception' | 'trainer'
      activo?: boolean
    }
    try {
      body = await request.json()
    } catch {
      return errorResponse(400, 'Invalid JSON body', origin)
    }

    if (!['create', 'update', 'deactivate'].includes(body.action || '')) {
      return errorResponse(400, 'Invalid action', origin)
    }
    if (body.action !== 'deactivate' &&
      (!body.email?.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/) ||
        !body.nombre?.trim() ||
        !['reception', 'trainer'].includes(body.rol || ''))) {
      return errorResponse(400, 'A valid name, email and staff role are required', origin)
    }
    if (body.action === 'create' && (body.password || '').length < 8) {
      return errorResponse(400, 'Password must contain at least 8 characters', origin)
    }
    if (body.action !== 'create' && !body.userId) {
      return errorResponse(400, 'A staff user id is required', origin)
    }

    // --- Operaciones privilegiadas con service_role ------------------------
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    let userId = body.userId
    let error: { message?: string; code?: string } | null = null

    if (body.action === 'create') {
      const created = await adminClient.auth.admin.createUser({
        email: body.email!.trim().toLowerCase(),
        password: body.password!,
        email_confirm: true,
        app_metadata: { gym_role: body.rol },
        user_metadata: { nombre: body.nombre!.trim() },
      })
      userId = created.data.user?.id
      error = created.error
    } else {
      const updated = await adminClient.auth.admin.updateUserById(body.userId!, {
        app_metadata: { gym_role: body.action === 'deactivate' ? 'disabled' : body.rol },
        ...(body.action === 'update'
          ? {
              email: body.email!.trim().toLowerCase(),
              user_metadata: { nombre: body.nombre!.trim() },
            }
          : {}),
      })
      error = updated.error
    }

    if (error || !userId) {
      const classified = classifySupabaseError(error)
      logInternal('supabase_auth_error', {
        action: body.action,
        status: classified.status,
      })
      return errorResponse(classified.status, classified.publicMessage, origin)
    }

    if (body.action === 'deactivate') {
      const result = await adminClient
        .from('staff_accounts')
        .update({ activo: false })
        .eq('user_id', userId)
      if (result.error) {
        const classified = classifySupabaseError(result.error)
        logInternal('staff_accounts_update_error', {
          action: 'deactivate',
          userId,
          status: classified.status,
        })
        return errorResponse(classified.status, classified.publicMessage, origin)
      }
      return json(200, { userId, activo: false }, origin)
    }

    const staff = await adminClient.from('staff_accounts').upsert(
      {
        user_id: userId,
        nombre: body.nombre!.trim(),
        email: body.email!.trim().toLowerCase(),
        rol: body.rol!,
        activo: true,
      },
      { onConflict: 'user_id' },
    ).select().single()
    if (staff.error) {
      const classified = classifySupabaseError(staff.error)
      logInternal('staff_accounts_upsert_error', {
        action: body.action,
        userId,
        status: classified.status,
      })
      return errorResponse(classified.status, classified.publicMessage, origin)
    }
    return json(200, { staff: staff.data }, origin)
  } catch (unexpectedError) {
    // --- Captura global de excepciones inesperadas -------------------------
    logInternal('unexpected_error', {
      message: String(unexpectedError?.message || unexpectedError),
    })
    return errorResponse(500, 'Internal error', origin)
  }
})
