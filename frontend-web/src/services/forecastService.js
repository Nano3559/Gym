import { supabase } from '../lib/supabase.js'
import { calculatePeriodBalance } from '../lib/balanceData.js'
import { shiftDay } from '../lib/projectionData.js'
import { daysFromBalance, replayCalibration, shadowProfile, SHADOW_CONFIG } from '../lib/shadowForecast.js'
import { buildForecast } from '../lib/forecast.js'
import { prepareShadowForecast, saveShadowForecast } from './shadowService.js'




export const SHADOW_AUTOSAVE = true

async function requireOwner() {
  if (!supabase) throw new Error('Supabase no está configurado.')
  const { data, error } = await supabase.auth.getUser()
  if (error || !data?.user) throw new Error('Inicia sesión.')
  return data.user.id
}

const notReady = (message, extra = {}) => ({ ready: false, forecast: { ready: false, messages: [message] }, ...extra })


export async function getExperimentalForecast(timezone) {
  const userId = await requireOwner()
  const paused = await supabase.from('progress_profiles').select('estimates_paused').eq('user_id', userId).maybeSingle()
  if (paused.error) throw paused.error
  if (paused.data?.estimates_paused) throw new Error('Suspendiste las estimaciones en Mi progreso. El diario y los pesajes siguen disponibles.')
  const { data, error } = await supabase.rpc('get_projection_data', { p_timezone: timezone })
  if (error) throw error
  const fields = ['weights', 'meals', 'sessions', 'annotations', 'statuses', 'estimates']
  if (!data || !Array.isArray(data.windows) || data.windows.length !== 3 || data.windows.some((w) => !w || fields.some((f) => !Array.isArray(w[f])))) {
    throw new Error('La respuesta de proyección está incompleta.')
  }
  const now = Date.now(), asOfDay = data.asOf
  const weights = [...new Map(data.windows.flatMap((w) => w.weights).map((w) => [w.id, w])).values()]
  const rows = data.windows.flatMap((w, i) => calculatePeriodBalance(w, shiftDay(asOfDay, -83 + i * 28), shiftDay(asOfDay, -56 + i * 28), timezone, now).rows)
  const meta = { asOfDay, timezone, readAt: data.read_at ?? null }

  const days = daysFromBalance({ rows, weights, timezone })
  const asOfT = days.find((d) => d.day === asOfDay)?.t
  if (asOfT == null) return notReady('Aún no hay días suficientes para la previsión experimental.', meta)
  const lastWeight = [...days].reverse().find((d) => Number.isFinite(d.weightKg))
  const w2 = data.windows[2]
  const profile = shadowProfile({ profile: w2.profile, birthDate: w2.birthDate, weightKg: lastWeight?.weightKg, asOf: asOfDay })
  if (!profile) return notReady('Completa sexo, estatura, fecha de nacimiento y un pesaje en Mi progreso para ver la previsión.', meta)
  const replay = replayCalibration({ days, asOf: asOfT, profile })
  if (!replay) return notReady('Todavía no hay datos suficientes para calibrar tu gasto.', meta)
  const target = Number(data.goal?.target_weight_kg)
  const forecast = buildForecast({
    days, asOf: asOfT, state: replay.state, profile, formulaKcal: replay.formulaKcal,
    goal: Number.isFinite(target) ? { targetKg: target } : null, calibration: SHADOW_CONFIG.config,
  })
  return { ready: forecast.ready === true, forecast, ...meta }
}



export async function autoSaveShadow(timezone, { storage = globalThis.localStorage, now = Date.now, uuid = () => globalThis.crypto.randomUUID() } = {}) {
  if (!SHADOW_AUTOSAVE) return { status: 'off' }
  const key = `forecast-shadow-attempt:${timezone}`
  const today = new Date(now()).toISOString().slice(0, 10)
  try { if (storage?.getItem(key) === today) return { status: 'skipped' } } catch {  }
  try { storage?.setItem(key, today) } catch {  }
  try {
    const made = await prepareShadowForecast(timezone)
    if (!made?.ready) return { status: 'not-ready', reason: made?.reason ?? null }
    await saveShadowForecast(made.record, uuid())
    return { status: 'saved' }
  } catch (error) {
    const message = String(error?.message ?? '')
    if (/Espera siete días/.test(message)) return { status: 'waiting' }
    if (/Suspendiste|suspendidas/.test(message)) return { status: 'paused' }
    return { status: 'error', message }
  }
}
