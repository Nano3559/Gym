






import { CALIBRATION_CONFIG, prepareForecast } from './energyCalibration.js'
import { FORECAST_CALIBRATION } from './forecastCalibration.js'

export const DISCLAIMER = 'Estimación orientativa basada en lo que registraste. No es consejo médico ni nutricional: consulta a un profesional de la salud antes de cambiar tu alimentación o tu actividad física.'


export const FORECAST_NOTES = Object.freeze({
  horizons: ['días', 'solicitado', '1, 4 y 12 semanas.'],
  level: ['probabilidad', 'solicitado', 'Nivel nominal del intervalo (80 %).'],
  ageMin: ['años', 'solicitado', 'Edad mínima admitida.'],
  ageMax: ['años', 'solicitado', 'Edad máxima admitida.'],
  maxWeeklyFraction: ['fracción del peso/semana', 'supuesto', 'Tope de ritmo semanal de cambio de peso (1 % ≈ 0,8 kg a 80 kg). Verificar con una guía clínica.'],
  floorKcalMale: ['kcal/día', 'supuesto', 'Piso calórico para los escenarios (hombres). Verificar con una guía clínica.'],
  floorKcalFemale: ['kcal/día', 'supuesto', 'Piso calórico para los escenarios (mujeres). Verificar con una guía clínica.'],
  scenarioMultipliers: ['× ingesta registrada', 'supuesto', 'Escenarios de ingesta ofrecidos además de «mantener lo registrado».'],
  goalMaxDays: ['días', 'solicitado', 'Una fecha de meta solo se estima dentro de 12 semanas.'],
  energyFeedback: ['kcal/kg/día', 'supuesto', 'El gasto baja al bajar de peso (δ + γ de Hall, sin verificar).'],
  fuseSlope: ['sí/no', 'supuesto', 'El ritmo combina el balance con la pendiente del peso.'],
  ratePriorSd: ['kg/día', 'supuesto', 'Contracción del ritmo hacia 0 (≈ desviación del ritmo entre personas del simulador). Estimar con registros reales.'],
  highMinLogShare: ['fracción', 'supuesto', 'Confianza alta: fracción mínima de días con alimentación completa en 28 días.'],
  highMinWeighIns: ['pesajes', 'supuesto', 'Confianza alta: pesajes mínimos en 28 días.'],
  highMinRevisions: ['revisiones', 'supuesto', 'Confianza alta: revisiones de calibración mínimas.'],
  midMinLogShare: ['fracción', 'supuesto', 'Confianza media: fracción mínima de días con alimentación completa.'],
  midMinWeighIns: ['pesajes', 'supuesto', 'Confianza media: pesajes mínimos en 28 días.'],
})

export const FORECAST_CONFIG = Object.freeze({
  horizons: Object.freeze({ 1: 7, 4: 28, 12: 84 }), 
  level: 0.8,
  ageMin: 19, ageMax: 59,
  maxWeeklyFraction: 0.01,
  floorKcalMale: 1500, floorKcalFemale: 1200,
  scenarioMultipliers: Object.freeze([0.9, 1.1]),
  goalMaxDays: 84,
  energyFeedback: 18, fuseSlope: true, ratePriorSd: 0.03,
  highMinLogShare: 0.7, highMinWeighIns: 12, highMinRevisions: 1,
  midMinLogShare: 0.4, midMinWeighIns: 5,
})

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
const isNum = (x) => typeof x === 'number' && Number.isFinite(x)



export function checkEligibility({ age, male, bmi }, config = FORECAST_CONFIG) {
  const reasons = []
  if (!Number.isInteger(age)) reasons.push('Falta una edad válida en tu perfil.')
  else if (age < config.ageMin || age > config.ageMax) reasons.push(`La previsión solo está disponible entre ${config.ageMin} y ${config.ageMax} años.`)
  if (typeof male !== 'boolean') reasons.push('Falta el sexo usado en la fórmula de gasto.')
  if (!isNum(bmi) || bmi < 15 || bmi > 60) reasons.push('El IMC está fuera del rango en el que la previsión es fiable.')
  return { eligible: reasons.length === 0, reasons }
}

export const capChange = (point, anchor, days, maxKgPerWeek) => {
  const limit = maxKgPerWeek * Math.max(0, days) / 7
  return clamp(point, anchor - limit, anchor + limit)
}
export const calorieFloor = (male, config = FORECAST_CONFIG) => (male ? config.floorKcalMale : config.floorKcalFemale)




export function confidenceLevel({ days, asOf, state }, config = FORECAST_CONFIG) {
  const win = days.filter((d) => d.t > asOf - 28 && d.t <= asOf)
  const first = Math.min(...days.map((d) => d.t))
  const covered = Math.max(1, asOf - Math.max(asOf - 27, first) + 1)
  const logged = win.filter((d) => d.mealsComplete === true && isNum(d.loggedKcal)).length
  const weighIns = win.filter((d) => isNum(d.weightKg)).length
  const share = logged / covered
  const revisions = state?.revisions ?? 0
  const detail = { loggedDays: logged, logShare: share, weighIns, revisions, daysOfData: covered }
  if (share >= config.highMinLogShare && weighIns >= config.highMinWeighIns && revisions >= config.highMinRevisions && covered >= 28) {
    return { level: 'alta', ...detail, reasons: ['Registras la mayoría de los días y te pesas con frecuencia; el gasto ya se calibró con tus datos.'] }
  }
  if (share >= config.midMinLogShare && weighIns >= config.midMinWeighIns && covered >= 14) {
    return { level: 'media', ...detail, reasons: ['Hay datos suficientes pero con huecos; el intervalo es más ancho.'] }
  }
  const why = []
  if (covered < 14) why.push('Llevas menos de dos semanas de datos.')
  if (share < config.midMinLogShare) why.push('Pocos días con la alimentación completa.')
  if (weighIns < config.midMinWeighIns) why.push('Pocos pesajes en las últimas cuatro semanas.')
  return { level: 'baja', ...detail, reasons: why.length ? why : ['Datos insuficientes.'] }
}




export function quantileFor(days, level = FORECAST_CONFIG.level, table = FORECAST_CALIBRATION, tier = null) {
  const q = table.q[tier] ?? table.q.todos 
  const hs = Object.keys(q).map(Number).sort((a, b) => a - b)
  const at = (h) => q[h][level]
  if (days <= hs[0]) return at(hs[0])
  if (days >= hs.at(-1)) return at(hs.at(-1))
  const j = hs.findIndex((h) => h >= days), lo = hs[j - 1], hi = hs[j]
  return at(lo) + (at(hi) - at(lo)) * (days - lo) / (hi - lo)
}

function band(res, anchorKg, maxKgPerWeek, q) {
  const point = capChange(res.point, anchorKg, res.distance, maxKgPerWeek)
  return { point, lo: point - q * res.sd, hi: point + q * res.sd, sd: res.sd, capped: point !== res.point }
}



export function buildForecast({ days, asOf, state, profile, formulaKcal, goal = null, config = FORECAST_CONFIG, calibration = CALIBRATION_CONFIG, table = FORECAST_CALIBRATION }) {
  const base = { disclaimer: DISCLAIMER, asOf, level: config.level, calibratedIntervals: table.calibrated, intervalSource: table.source }
  const eligibility = checkEligibility(profile, config)
  if (!eligibility.eligible) return { ...base, ready: false, eligible: false, messages: eligibility.reasons }
  const prep = prepareForecast({ days, asOf, state, profile, formulaKcal, config: { ...calibration, energyFeedback: config.energyFeedback, fuseSlope: config.fuseSlope, ratePriorSd: config.ratePriorSd } })
  if (!prep.ready) return { ...base, ready: false, eligible: true, messages: [prep.reason] }

  const confidence = confidenceLevel({ days, asOf, state }, config)
  const maxKgPerWeek = config.maxWeeklyFraction * prep.anchor
  const floor = calorieFloor(profile.male, config)
  const warnings = []
  const rateCapped = new Set()

  const horizons = Object.entries(config.horizons).map(([weeks, d]) => {
    const r = prep.at(d)
    const b = band(r, prep.anchor, maxKgPerWeek, quantileFor(d, config.level, table, confidence.level))
    if (b.capped) rateCapped.add(`${weeks} semana(s)`)
    return { weeks: Number(weeks), days: d, ...b, changeKg: b.point - prep.anchor }
  })

  
  const scenarios = []
  if (prep.hasBalance) {
    const intake = prep.intakeKcal
    if (intake < floor) warnings.push(`La ingesta registrada (${Math.round(intake)} kcal/día) está por debajo del mínimo de ${floor} kcal/día: puede que falte registrar comidas. No se ofrecen escenarios con menos ingesta.`)
    const defs = [{ id: 'actual', label: 'Mantener lo que registras', mult: 1 }, ...config.scenarioMultipliers.map((m) => ({ id: m < 1 ? `menos-${Math.round((1 - m) * 100)}` : `mas-${Math.round((m - 1) * 100)}`, label: m < 1 ? `Comer ${Math.round((1 - m) * 100)} % menos` : `Comer ${Math.round((m - 1) * 100)} % más`, mult: m }))]
    for (const s of defs) {
      const wanted = intake * s.mult
      if (s.mult < 1 && intake <= floor) continue
      const used = Math.max(floor, wanted)
      scenarios.push({
        id: s.id, label: s.label, intakeKcal: used, floorApplied: used > wanted + 1e-9,
        horizons: Object.entries(config.horizons).map(([weeks, d]) => {
          const b = band(prep.at(d, { intakeKcal: s.mult === 1 ? null : used }), prep.anchor, maxKgPerWeek, quantileFor(d, config.level, table, confidence.level))
          return { weeks: Number(weeks), days: d, ...b, changeKg: b.point - prep.anchor }
        }),
      })
    }
  } else warnings.push('Sin ingesta registrada reciente no se pueden calcular escenarios de ingesta; el intervalo refleja solo la tendencia.')
  if (rateCapped.size) warnings.push(`El ritmo previsto superaba el tope de ${(config.maxWeeklyFraction * 100).toFixed(0)} % del peso por semana y se limitó (${[...rateCapped].join(', ')}).`)

  return {
    ...base, ready: true, eligible: true, anchorKg: prep.anchor, basis: prep.basis, expenditureKcal: prep.expenditureKcal, intakeKcal: prep.intakeKcal,
    confidence, horizons, scenarios, warnings, goal: goal ? goalDateRange({ prep, goal, maxKgPerWeek, config, table, tier: confidence.level }) : null,
  }
}


export function goalDateRange({ prep, goal, maxKgPerWeek, config = FORECAST_CONFIG, table = FORECAST_CALIBRATION, intakeKcal = null, tier = null }) {
  const target = goal.targetKg
  if (!isNum(target) || target < 20 || target > 500) return { status: 'invalida', message: 'La meta está fuera del rango admitido.' }
  const delta = target - prep.anchor
  if (Math.abs(delta) < 0.3) return { status: 'ya-alcanzada', message: 'Tu peso ya está en la meta.' }
  const dir = Math.sign(delta)
  const earliestPossible = Math.ceil(Math.abs(delta) / (maxKgPerWeek / 7)) 
  let optimistic = null, central = null, pessimistic = null
  for (let d = 1; d <= config.goalMaxDays; d++) {
    const r = prep.at(d, intakeKcal == null ? {} : { intakeKcal })
    const q = quantileFor(d, config.level, table, tier)
    const reach = (x) => (dir < 0 ? x <= target : x >= target)
    const pt = capChange(r.point, prep.anchor, r.distance, maxKgPerWeek)
    const lo = pt - q * r.sd, hi = pt + q * r.sd
    if (optimistic == null && reach(dir < 0 ? lo : hi)) optimistic = d
    if (central == null && reach(pt)) central = d
    if (pessimistic == null && reach(dir < 0 ? hi : lo)) { pessimistic = d; break }
  }
  const lim = (d) => (d == null ? null : Math.max(d, earliestPossible))
  if (central == null && optimistic == null) return { status: 'fuera-de-horizonte', message: 'Con lo que registras ahora no se puede estimar una fecha dentro de 12 semanas.', earliestDays: null, centralDays: null, latestDays: null, rateLimitDays: earliestPossible }
  return {
    status: 'estimada', targetKg: target,
    earliestDays: lim(optimistic), centralDays: lim(central), latestDays: lim(pessimistic), 
    rateLimitDays: earliestPossible,
    message: pessimistic == null ? 'El extremo pesimista no llega a la meta en 12 semanas.' : 'Rango con el nivel de confianza indicado; no es una fecha garantizada.',
  }
}
