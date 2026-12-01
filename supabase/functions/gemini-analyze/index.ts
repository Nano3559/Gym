import { createClient } from 'jsr:@supabase/supabase-js@2'
import { handleRequest } from './handler.ts'










Deno.serve((request: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return new Response(JSON.stringify({ code: 'internal', error: 'Configuración incompleta de la función.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  return handleRequest(request, {
    env: Deno.env,
    fetch,
    async getUser(authorization) {
      const callerClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authorization } },
        auth: { persistSession: false, autoRefreshToken: false },
      })
      const { data, error } = await callerClient.auth.getUser()
      if (error || !data.user) return null
      return {
        id: data.user.id,
        gymRole: data.user.app_metadata?.gym_role ?? null,
        emailConfirmed: Boolean(data.user.email_confirmed_at),
      }
    },
    async consumeQuota(userId, limits) {
      const { data, error } = await adminClient.rpc('consume_ai_quota', {
        p_user_id: userId,
        p_per_minute: limits.perMinute,
        p_per_day: limits.perDay,
        p_global_per_day: limits.globalPerDay,
      })
      if (error) throw new Error(error.message)
      const row = Array.isArray(data) ? data[0] : data
      if (!row) throw new Error('consume_ai_quota no devolvió resultado')
      return { allowed: Boolean(row.allowed), retryAfterSeconds: Number(row.retry_after_seconds) || 0 }
    },
  })
})
