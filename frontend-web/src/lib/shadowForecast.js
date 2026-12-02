


import { CALIBRATION_CONFIG, CALIBRATION_VERSION, initCalibration, observeExpenditure, reviseCalibration } from './energyCalibration.js'
import { FORECAST_CONFIG, buildForecast } from './forecast.js'
import { shiftDay, maturedOutcome } from './projectionData.js'

export const SHADOW_VERSION = 'shadow-v1'
export const INCUMBENT_VERSION = 'observed-weekly-v2'
const isNum = (x) => typeof x === 'number' && Number.isFinite(x)
const dayNumber = (day) => Math.round(Date.parse(`${day}T12:00Z`) / 86400000)
const round = (x, d = 3) => (isNum(x) ? Math.round(x * 10 ** d) / 10 ** d : null)
const localKey = (iso, timezone) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))

export const SHADOW_CONFIG = Object.freeze({
  config: Object.freeze({ ...CALIBRATION_CONFIG, energyFeedback: FORECAST_CONFIG.energyFeedback, fuseSlope: FORECAST_CONFIG.fuseSlope, ratePriorSd: FORECAST_CONFIG.ratePriorSd }),
  horizonDays: Object.freeze(Object.values(FORECAST_CONFIG.horizons)), 
})


export function shadowProfile({ profile, birthDate, weightKg, asOf }) {
  const height = Number(profile?.height_cm)
  const age = /^\d{4}-\d{2}-\d{2}$/.test(birthDate || '') ? Number(asOf.slice(0, 4)) - Number(birthDate.slice(0, 4)) - (asOf.slice(5) < birthDate.slice(5) ? 1 : 0) : null
  if (!['male', 'female'].includes(profile?.formula_sex) || !(height >= 100 && height <= 250) || !isNum(weightKg) || age == null) return null
  return { bmi: weightKg / (height / 100) ** 2, age, male: profile.formula_sex === 'male' }
}


export function daysFromBalance({ rows, weights, timezone }) {
  if (!rows?.length) return []
  const byDay = new Map()
  for (const w of weights || []) {
    if (!isNum(Number(w?.weight_kg)) || !Number.isFinite(Date.parse(w?.measured_at))) continue
    const key = localKey(w.measured_at, timezone)
    ;(byDay.get(key) || byDay.set(key, []).get(key)).push(Number(w.weight_kg))
  }
  const first = dayNumber(rows[0].day)
  return rows.map((r) => {
    const ws = (byDay.get(r.day) || []).sort((a, b) => a - b)
    const complete = !(r.issues || []).includes('Alimentación incompleta.') && isNum(r.intake)
    return {
      t: dayNumber(r.day) - first, day: r.day,
      weightKg: ws.length ? (ws.length % 2 ? ws[(ws.length - 1) / 2] : (ws[ws.length / 2 - 1] + ws[ws.length / 2]) / 2) : null,
      mealsComplete: complete, loggedKcal: complete ? r.intake : null,
      formulaKcal: isNum(r.expenditure) ? r.expenditure : null,
    }
  })
}


export function replayCalibration({ days, asOf, profile, config = SHADOW_CONFIG.config }) {
  const firstW = days.find((d) => isNum(d.weightKg) && d.t <= asOf)?.t
  if (firstW == null) return null
  let state = null, formulaNow = null
  for (let t = firstW; t <= asOf; t++) {
    const k = t - firstW
    if (!(k < 14 || k % 7 === 0 || t === asOf)) continue
    const upto = days.filter((d) => d.t <= t)
    const recent = upto.filter((d) => isNum(d.formulaKcal)).slice(-7)
    if (!recent.length) continue
    formulaNow = recent.reduce((s, d) => s + d.formulaKcal, 0) / recent.length
    if (!state) state = initCalibration({ formulaKcal: formulaNow, profile, config })
    if (k % 7 === 0 || state.revisions === 0) state = reviseCalibration(state, observeExpenditure({ days: upto, asOf: t, profile, firstT: firstW, config }), t, config).state
  }
  return state && formulaNow != null ? { state, formulaKcal: formulaNow } : null
}


export function makeShadowRecord({ snapshot, balanceRows, weights, profile, birthDate, timezone }) {
  const asOf = snapshot?.asOf
  if (!asOf) return { ready: false, reason: 'Falta el corte de la proyección vigente.' }
  const days = daysFromBalance({ rows: balanceRows, weights, timezone })
  const asOfT = days.find((d) => d.day === asOf)?.t
  if (asOfT == null) return { ready: false, reason: 'El corte no está en las filas de balance.' }
  const lastW = [...days].reverse().find((d) => isNum(d.weightKg))
  const p = shadowProfile({ profile, birthDate, weightKg: lastW?.weightKg, asOf })
  if (!p) return { ready: false, reason: 'Falta sexo, estatura, fecha de nacimiento o peso para el modelo nuevo.' }
  const replay = replayCalibration({ days, asOf: asOfT, profile: p })
  if (!replay) return { ready: false, reason: 'No hay datos suficientes para calibrar.' }
  const f = buildForecast({ days, asOf: asOfT, state: replay.state, profile: p, formulaKcal: replay.formulaKcal, calibration: SHADOW_CONFIG.config })
  if (!f.ready) return { ready: false, reason: (f.messages || ['El modelo nuevo no pudo emitir.'])[0] }
  return {
    ready: true,
    record: {
      version: SHADOW_VERSION, asOf, timezone,
      incumbent: snapshot.ready ? { version: INCUMBENT_VERSION, snapshotVersion: snapshot.version, anchor: round(snapshot.anchor), projected: round(snapshot.projected), targetDay: snapshot.targetDay, horizon: 7 } : null,
      candidate: {
        version: CALIBRATION_VERSION, anchor: round(f.anchorKg), basis: f.basis, confidence: f.confidence.level, offsetKcal: round(replay.state.offset, 1), calibrated: f.calibratedIntervals === true,
        horizons: f.horizons.map((h) => ({ days: h.days, targetDay: shiftDay(asOf, h.days), point: round(h.point), lo: round(h.lo), hi: round(h.hi) })),
      },
      constant: { anchor: round(f.anchorKg) },
      note: 'Constantes del modelo sin verificar; solo evaluación en sombra, no se muestra a la persona.',
    },
  }
}


export function evaluateShadow(rows, weights, timezone, asOf) {
  const out = []
  for (const row of rows.filter((r) => r.timezone === timezone)) {
    const rec = row.record
    if (rec?.version !== SHADOW_VERSION) { out.push({ id: row.id, status: 'Versión anterior: no se mezcla' }); continue }
    const emitted = Date.parse(row.created_at)
    if (!Number.isFinite(emitted)) { out.push({ id: row.id, status: 'Emisión sin fecha verificable' }); continue }
    for (const h of rec.candidate.horizons) {
      if (h.targetDay > asOf) { out.push({ id: row.id, asOf: rec.asOf, days: h.days, status: 'Pendiente de pesajes posteriores' }); continue }
      const o = maturedOutcome(weights, timezone, emitted, shiftDay(rec.asOf, h.days - 6), h.targetDay)
      if (o.status !== 'Evaluada') { out.push({ id: row.id, asOf: rec.asOf, days: h.days, status: o.status }); continue }
      const inc = h.days === 7 && rec.incumbent && isNum(rec.incumbent.projected) ? rec.incumbent.projected : null
      out.push({
        id: row.id, asOf: rec.asOf, days: h.days, status: 'Evaluada', actual: o.actual, confidence: rec.candidate.confidence,
        candidateError: Math.abs(h.point - o.actual), candidateSigned: h.point - o.actual, covered: o.actual >= h.lo && o.actual <= h.hi,
        constantError: Math.abs(rec.constant.anchor - o.actual),
        incumbentError: inc == null ? null : Math.abs(inc - o.actual),
      })
    }
  }
  return out
}

export function summarizeShadow(evaluation) {
  const done = evaluation.filter((r) => r.status === 'Evaluada')
  const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null)
  const byHorizon = {}
  for (const h of SHADOW_CONFIG.horizonDays) {
    const R = done.filter((r) => r.days === h)
    const paired = R.filter((r) => r.incumbentError != null)
    byHorizon[h] = {
      count: R.length, candidateMae: mean(R.map((r) => r.candidateError)), constantMae: mean(R.map((r) => r.constantError)),
      bias: mean(R.map((r) => r.candidateSigned)), coverage: R.length ? R.filter((r) => r.covered).length / R.length : null,
      pairedCount: paired.length, pairedCandidateMae: mean(paired.map((r) => r.candidateError)), pairedIncumbentMae: mean(paired.map((r) => r.incumbentError)),
    }
  }
  return { count: done.length, pending: evaluation.filter((r) => r.status === 'Pendiente de pesajes posteriores').length, byHorizon }
}
