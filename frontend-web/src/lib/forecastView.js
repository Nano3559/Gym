



import { shiftDay } from './projectionData.js'

const isNum = (x) => typeof x === 'number' && Number.isFinite(x)

export const SCENARIO_FALLBACK = Object.freeze({ id: 'actual', label: 'Mantener lo que registras' })

export function fmtKg(value, digits = 1) {
  if (!isNum(value)) return 'No disponible'
  return `${value.toLocaleString('es', { minimumFractionDigits: digits, maximumFractionDigits: digits })} kg`
}

export function fmtChange(value, digits = 1) {
  if (!isNum(value)) return 'No disponible'
  if (Math.abs(value) < 0.05) return 'Sin cambio'
  const text = Math.abs(value).toLocaleString('es', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return `${value < 0 ? '−' : '+'}${text} kg`
}

export function fmtDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return 'fecha no disponible'
  const date = new Date(`${day}T12:00:00Z`)
  
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return 'fecha no disponible'
  return date.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export const weeksLabel = (weeks) => `${weeks} ${weeks === 1 ? 'semana' : 'semanas'}`


export function pickScenario(forecast, id = SCENARIO_FALLBACK.id) {
  const list = forecast?.scenarios ?? []
  const found = list.find((s) => s.id === id) ?? list.find((s) => s.id === SCENARIO_FALLBACK.id)
  if (found) return { id: found.id, label: found.label, intakeKcal: found.intakeKcal, floorApplied: found.floorApplied === true, horizons: found.horizons }
  return { ...SCENARIO_FALLBACK, intakeKcal: isNum(forecast?.intakeKcal) ? forecast.intakeKcal : null, floorApplied: false, horizons: forecast?.horizons ?? [] }
}


export function horizonRows({ forecast, scenario, asOfDay }) {
  const anchor = forecast?.anchorKg
  return (scenario?.horizons ?? [])
    .filter((h) => [h.point, h.lo, h.hi].every(isNum))
    .map((h) => ({
      weeks: h.weeks, days: h.days, label: weeksLabel(h.weeks), targetDay: shiftDay(asOfDay, h.days),
      point: h.point, lo: h.lo, hi: h.hi, changeKg: isNum(anchor) ? h.point - anchor : null,
      capped: h.capped === true, constant: isNum(anchor) ? anchor : null,
    }))
}

const minTickGap = 64

function lastShownX(pts, index, x) {
  let last = x(pts[0].days)
  for (let i = 1; i < index; i++) if (x(pts[i].days) - last >= minTickGap) last = x(pts[i].days)
  return last
}



export function chartModel({ anchorKg, horizons, width = 600, height = 230, pad = { l: 56, r: 16, t: 14, b: 36 } }) {
  const hs = (horizons ?? []).filter((h) => [h.days, h.point, h.lo, h.hi].every(isNum) && h.days > 0)
  if (!isNum(anchorKg) || !hs.length) return null
  const maxDay = Math.max(...hs.map((h) => h.days))
  const values = [anchorKg, ...hs.flatMap((h) => [h.lo, h.hi, h.point])]
  let min = Math.min(...values), max = Math.max(...values)
  const margin = Math.max(0.3, (max - min) * 0.08)
  min -= margin; max += margin
  const x = (day) => pad.l + (day / maxDay) * (width - pad.l - pad.r)
  const y = (kg) => pad.t + ((max - kg) / (max - min)) * (height - pad.t - pad.b)
  const pts = [{ days: 0, point: anchorKg, lo: anchorKg, hi: anchorKg, weeks: 0 }, ...[...hs].sort((a, b) => a.days - b.days)]
  const f = (n) => n.toFixed(1)
  const upper = pts.map((p) => `${f(x(p.days))},${f(y(p.hi))}`)
  const lower = [...pts].reverse().map((p) => `${f(x(p.days))},${f(y(p.lo))}`)
  const mid = (min + max) / 2
  return {
    width, height, min, max,
    band: `M${upper.join(' L')} L${lower.join(' L')} Z`,
    center: `M${pts.map((p) => `${f(x(p.days))},${f(y(p.point))}`).join(' L')}`,
    constantY: y(anchorKg), left: x(0), right: x(maxDay),
    points: pts.map((p) => ({ days: p.days, x: x(p.days), yPoint: y(p.point), yLo: y(p.lo), yHi: y(p.hi) })),
    
    
    xTicks: pts.map((p, i) => ({ x: x(p.days), label: p.days === 0 ? 'Hoy' : weeksLabel(Math.round(p.days / 7)), show: i === 0 || x(p.days) - lastShownX(pts, i, x) >= minTickGap })),
    yTicks: [max, mid, min].map((kg) => ({ y: y(kg), label: fmtKg(kg) })),
  }
}

export function chartDescription({ rows, anchorKg, level = 0.8 }) {
  if (!rows?.length) return 'Sin previsión disponible.'
  const parts = rows.map((r) => `a ${r.label}: entre ${fmtKg(r.lo)} y ${fmtKg(r.hi)}`)
  return `Peso de referencia hoy ${fmtKg(anchorKg)}. Rango del ${Math.round(level * 100)} %: ${parts.join('; ')}.`
}


export function goalText(goal, asOfDay) {
  if (!goal) return null
  if (goal.status !== 'estimada') return { tone: 'neutral', text: goal.message }
  const date = (d) => fmtDay(shiftDay(asOfDay, d))
  const central = goal.centralDays != null ? ` Lo más probable: ${date(goal.centralDays)}.` : ''
  if (goal.latestDays == null) {
    return { tone: 'neutral', text: `Podrías llegar a ${fmtKg(goal.targetKg)} desde el ${date(goal.earliestDays ?? goal.centralDays)}.${central} El extremo pesimista supera las 12 semanas.` }
  }
  return { tone: 'neutral', text: `Llegarías a ${fmtKg(goal.targetKg)} entre el ${date(goal.earliestDays ?? goal.centralDays)} y el ${date(goal.latestDays)}.${central} No es una fecha garantizada.` }
}

export const CONFIDENCE_LABEL = Object.freeze({ alta: 'Confianza alta', media: 'Confianza media', baja: 'Confianza baja' })

export function confidenceView(confidence) {
  const level = ['alta', 'media', 'baja'].includes(confidence?.level) ? confidence.level : 'baja'
  return { level, label: CONFIDENCE_LABEL[level], reasons: Array.isArray(confidence?.reasons) ? confidence.reasons : [] }
}


export function notReadyMessages(forecast) {
  const list = forecast?.messages
  return Array.isArray(list) && list.length ? list : ['Aún no hay datos suficientes para la previsión experimental.']
}
