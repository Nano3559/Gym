import { supabase, isSupabaseConfigured } from '../lib/supabase'

const MONEDA = 'BOB'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

















async function resolverPlanIdUUID(planId) {
  if (!planId) return null
  if (UUID_REGEX.test(planId)) return planId

  if (!isSupabaseConfigured || !supabase) return null

  
  const { data: porCodigo } = await supabase
    .from('plans')
    .select('id')
    .eq('codigo', planId)
    .maybeSingle()
  if (porCodigo?.id) return porCodigo.id

  
  const { data: porNombre } = await supabase
    .from('plans')
    .select('id')
    .ilike('nombre', `%${planId}%`)
    .maybeSingle()
  if (porNombre?.id) return porNombre.id

  
  const { data: respaldo } = await supabase
    .from('plans')
    .select('id')
    .order('precio', { ascending: true })
    .limit(1)
    .maybeSingle()
  return respaldo?.id || null
}


export function generarTransactionId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `txn-${crypto.randomUUID().slice(0, 13)}`
  }
  return `txn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}








export function generarPayloadQR(user, plan, transactionId) {
  const payload = {
    transaction_id: transactionId,
    monto: Number(plan.precio),
    moneda: MONEDA,
    plan_id: plan.id,
    plan_nombre: plan.nombre,
    user_id: user?.id || null,
    email: user?.email || null,
    timestamp: new Date().toISOString(),
  }
  return JSON.stringify(payload)
}





export async function crearRegistroPagoPendiente({ userId, planId, monto, metodoPago, transactionId, qrPayload }) {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, message: 'Supabase no está configurado.' }
  }
  const planUUID = await resolverPlanIdUUID(planId)
  const fila = {
    user_id: userId,
    monto,
    metodo_pago: metodoPago,
    estado_pago: 'pendiente',
    transaction_id: transactionId,
    qr_code_payload: qrPayload,
  }
  if (planUUID) fila.plan_id = planUUID
  const { error } = await supabase.from('payments').insert(fila)
  if (error) return { ok: false, message: error.message }
  return { ok: true }
}





export async function confirmarPagoExitoso({ transactionId, userId, planId, monto, metodoPago }) {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, message: 'Supabase no está configurado.' }
  }
  const planUUID = await resolverPlanIdUUID(planId)
  if (!planUUID) {
    return { ok: false, message: 'No se pudo resolver un plan válido para confirmar el pago.' }
  }
  const { data, error } = await supabase.rpc('procesar_pago_exitoso', {
    p_transaction_id: transactionId,
    p_user_id: userId,
    p_plan_id: planUUID,
    p_monto: monto,
    p_metodo_pago: metodoPago,
  })
  if (error) return { ok: false, message: error.message }
  return { ok: true, membership: data }
}






export function escucharEstadoPago(transactionId, onUpdate) {
  if (!isSupabaseConfigured || !supabase) return () => {}

  const channel = supabase
    .channel(`pago-${transactionId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'payments',
        filter: `transaction_id=eq.${transactionId}`,
      },
      (payload) => {
        onUpdate(payload.new || null)
      }
    )
    .subscribe()

  return () => {
    supabase.removeChannel(channel)
  }
}