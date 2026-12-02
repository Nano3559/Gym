// Evalúa métodos de proyección sobre usuarios virtuales con origen semanal.
// `observed-weekly-v2` es la función real de la aplicación (makeProjection),
// encadenada igual que backtestProjection: una emisión por semana, con la
// emisión anterior como `previous`.
import './fast-intl.mjs'
import { makeProjection, shiftDay } from '../../frontend-web/src/lib/projectionData.js'
import { median } from './metrics.mjs'

export const HORIZONS = [7, 28]
export const FIRST_ORIGIN = 27 // 28 días completos: días 0..27
export const STEP = 7
export const TIMEZONE = 'UTC'
export const METHODS = ['constant-anchor', 'constant-last', 'observed-weekly-v2', 'balance-7700', 'oracle']

const obsWindow = (user, from, to) => {
  const out = []
  for (let i = Math.max(0, from); i <= to; i++) if (user.observed[i] != null) out.push(user.observed[i])
  return out
}

// Resultado observable: mediana de los pesajes diarios de los 7 días que
// terminan en el horizonte, con al menos 3 días (igual que evaluateProjections).
export const observedTarget = (user, a, h) => {
  const xs = obsWindow(user, a + h - 6, a + h)
  return xs.length >= 3 ? median(xs) : null
}
export const trueTarget = (user, a, h) => {
  let s = 0
  for (let i = a + h - 6; i <= a + h; i++) s += user.trueWeight[i]
  return s / 7
}
const anchorOf = (user, a) => { const xs = obsWindow(user, a - 6, a); return xs.length >= 3 ? median(xs) : null }
const lastOf = (user, a) => { for (let i = a; i >= a - 6; i--) if (user.observed[i] != null) return user.observed[i]; return null }

export function bucketIssue(message) {
  return String(message).replace(/\d{4}-\d{2}-\d{2}/g, 'FECHA').replace(/\d+(,\d+)?/g, 'N')
}

export function scheduledOrigins(days) {
  const out = []
  for (let a = FIRST_ORIGIN; a + Math.max(...HORIZONS) <= days - 1; a += STEP) out.push(a)
  return out
}

export function evaluateUser(user) {
  const days = user.day.length
  const records = [], reasons = {}
  let previous = null
  for (const a of scheduledOrigins(days)) {
    const asOf = user.day[a]
    const weights = []
    const rows = []
    for (let i = a - 27; i <= a; i++) {
      if (user.observed[i] != null) weights.push({ id: `${user.id}-${i}`, measured_at: `${user.day[i]}T07:30:00Z`, weight_kg: user.observed[i] })
      rows.push({ day: user.day[i], eligible: user.eligible[i], balance: user.eligible[i] ? user.balance[i] : null })
    }
    const now = Date.parse(`${shiftDay(asOf, 1)}T12:00:00Z`)
    const snapshot = makeProjection({ weights, balance: { rows }, asOf, timezone: TIMEZONE, previous, now })
    if (snapshot.ready) previous = { id: `${user.id}-${a}`, as_of: asOf, timezone: TIMEZONE, snapshot, created_at: new Date(now).toISOString() }
    else for (const issue of snapshot.issues || []) { const k = bucketIssue(issue); reasons[k] = (reasons[k] || 0) + 1 }

    const anchor = anchorOf(user, a), last = lastOf(user, a)
    const eligibleBalances = rows.filter((r) => r.eligible && Number.isFinite(r.balance)).map((r) => r.balance)
    const speeds = snapshot.ready ? [...snapshot.slopes, snapshot.slope] : null

    for (const h of HORIZONS) {
      const m = {}
      m['constant-anchor'] = anchor == null ? null : [anchor, null, null]
      m['constant-last'] = last == null ? null : [last, null, null]
      if (snapshot.ready) {
        m['observed-weekly-v2'] = h === 7
          ? [snapshot.projected, snapshot.scenarios.low, snapshot.scenarios.high]
          // Extrapolación del mismo método a 28 días: no es una salida entregada por la aplicación.
          : [snapshot.anchor + snapshot.slope * h, snapshot.anchor + Math.min(...speeds) * h, snapshot.anchor + Math.max(...speeds) * h]
      } else m['observed-weekly-v2'] = null
      m['balance-7700'] = anchor != null && eligibleBalances.length >= 14
        ? [anchor + (eligibleBalances.reduce((s, x) => s + x, 0) / eligibleBalances.length) * h / 7700, null, null] : null
      const yt = trueTarget(user, a, h)
      m.oracle = [yt, null, null]
      records.push({ u: user.index, goal: user.goal, arch: user.archetype, a, h, yo: observedTarget(user, a, h), yt, anchor, m })
    }
  }
  return { records, reasons }
}
