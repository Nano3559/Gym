import { createClient } from 'jsr:@supabase/supabase-js@2'


function corsHeadersFor(request: Request) {
  const allowed = (Deno.env.get('APP_ORIGINS') || '').split(',').map((o) => o.trim()).filter(Boolean)
  const origin = request.headers.get('Origin') || ''
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
  if (origin && allowed.includes(origin)) headers['Access-Control-Allow-Origin'] = origin
  return headers
}

function json(request: Request, status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeadersFor(request), 'Content-Type': 'application/json' },
  })
}



const BAN_FOREVER = '876000h'

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeadersFor(request) })
  if (request.method !== 'POST') return json(request, 405, { error: 'Method not allowed' })

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return json(request, 401, { error: 'Unauthorized' })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json(request, 500, { error: 'Missing Supabase function configuration' })
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: callerData, error: callerError } = await callerClient.auth.getUser()
  if (callerError || !callerData.user) return json(request, 401, { error: 'Invalid session' })
  
  const callerRole = callerData.user.app_metadata?.gym_role
  if (callerRole !== 'admin') {
    return json(request, 403, { error: 'Only administrators can manage staff' })
  }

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
    return json(request, 400, { error: 'Invalid JSON body' })
  }

  if (!['create', 'update', 'deactivate'].includes(body.action || '')) {
    return json(request, 400, { error: 'Invalid action' })
  }
  if (body.action !== 'deactivate' &&
    (!body.email?.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/) ||
      !body.nombre?.trim() ||
      !['reception', 'trainer'].includes(body.rol || ''))) {
    return json(request, 400, { error: 'A valid name, email and staff role are required' })
  }
  if (body.action === 'create' && (body.password || '').length < 8) {
    return json(request, 400, { error: 'Password must contain at least 8 characters' })
  }
  if (body.action !== 'create' && !body.userId) {
    return json(request, 400, { error: 'A staff user id is required' })
  }
  if (body.action !== 'create' && body.userId === callerData.user.id) {
    return json(request, 400, { error: 'Un administrador no puede modificar su propia cuenta desde aquí' })
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  
  if (body.action !== 'create') {
    const target = await adminClient.from('staff_accounts').select('user_id').eq('user_id', body.userId!).maybeSingle()
    if (target.error) return json(request, 500, { error: target.error.message })
    if (!target.data) return json(request, 404, { error: 'La cuenta no es de personal' })
  }

  let userId = body.userId
  let error: { message: string } | null = null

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
  } else if (body.action === 'deactivate') {
    const updated = await adminClient.auth.admin.updateUserById(body.userId!, {
      app_metadata: { gym_role: 'disabled' },
      ban_duration: BAN_FOREVER,
    })
    error = updated.error
  } else {
    const updated = await adminClient.auth.admin.updateUserById(body.userId!, {
      app_metadata: { gym_role: body.rol },
      email: body.email!.trim().toLowerCase(),
      user_metadata: { nombre: body.nombre!.trim() },
    })
    error = updated.error
  }
  if (error || !userId) return json(request, 400, { error: error?.message || 'Could not update staff account' })

  if (body.action === 'deactivate') {
    const result = await adminClient
      .from('staff_accounts')
      .update({ activo: false })
      .eq('user_id', userId)
    if (result.error) return json(request, 500, { error: result.error.message })
    return json(request, 200, { userId, activo: false })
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
    
    if (body.action === 'create') await adminClient.auth.admin.deleteUser(userId)
    return json(request, 500, { error: staff.error.message })
  }
  return json(request, 200, { staff: staff.data })
})
