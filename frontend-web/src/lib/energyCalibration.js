
























export const CALIBRATION_VERSION = 'energy-calibration-v1'



export const HALL_UNVERIFIED = Object.freeze({
  verified: false,
  rhoFKcal: 39500 / 4.184, 
  rhoLKcal: 7600 / 4.184, 
  forbesC0: 10.4, 
  bodyFat: Object.freeze({ bmi: 1.2, age: 0.23, male: -10.8, constant: -5.4 }), 
})


export const CALIBRATION_NOTES = Object.freeze({
  window: ['días', 'supuesto', 'Ventana de pesajes e ingesta de cada observación (igual que la ventana de v2).'],
  minWeighIns: ['pesajes', 'supuesto', 'Mínimo de pesajes en la ventana para estimar pendiente.'],
  minSpanDays: ['días', 'supuesto', 'Separación mínima entre primer y último pesaje de la ventana.'],
  minMealDays: ['días', 'supuesto', 'Mínimo de días con alimentación completa en la ventana.'],
  stepKcal: ['kcal/día', 'heredado', 'Límite de cambio por revisión: el mismo que el ajuste anterior (correctionStep).'],
  refreshDays: ['días', 'heredado', 'Intervalo mínimo entre revisiones: el mismo que el ajuste anterior.'],
  priorUnderreport: ['fracción', 'opcional', 'Prior de subregistro por IMC {base, perBmi, cap} para el arranque en frío. Apagado por defecto; sus valores son los del simulador (Hill y Davies 2001, sin verificar).'],
  maxOffsetKcal: ['kcal/día', 'opcional', 'Tope absoluto adicional (el ajuste anterior usaba 200). No se aplica por defecto.'],
  maxOffsetRel: ['fracción', 'supuesto', 'Sustituye el tope absoluto de ±200 kcal: el desfase no supera este porcentaje de la fórmula.'],
  priorSdRel: ['fracción', 'supuesto', 'Incertidumbre inicial del gasto efectivo respecto a la fórmula (error de la fórmula más sesgo de registro).'],
  processSdKcal: ['kcal/día por semana', 'supuesto', 'Deriva semanal posible del gasto efectivo (cambios de hábito, adaptación).'],
  overlapInflation: ['sin unidad', 'derivado', 'Ventana 28 d / revisión 7 d: cada observación comparte 3/4 de sus datos con la anterior; se infla su varianza ×4.'],
  selectionSdRel: ['fracción', 'supuesto', 'Sesgo posible de los días registrados frente a los no registrados, por fracción no registrada.'],
  fallbackIntakeCv: ['fracción', 'supuesto', 'Variabilidad diaria de la ingesta registrada si hay pocos días.'],
  provisionalFormulaSdRel: ['fracción', 'supuesto', 'Incertidumbre extra de la fórmula si ningún día de la ventana tiene la actividad completa.'],
  bodyFatSdRel: ['fracción del peso', 'supuesto', 'Incertidumbre de la masa grasa estimada con IMC, edad y sexo.'],
  waterSdRel: ['fracción del peso', 'supuesto', 'Desviación de un pesaje respecto a la tendencia, antes de ver datos propios.'],
  waterPriorWeight: ['pesajes', 'supuesto', 'Peso de ese valor inicial al combinarlo con la dispersión propia.'],
  targetWeighIns: ['pesajes', 'supuesto', 'Pesajes típicos de la ventana del resultado observable.'],
  noInfoRateSd: ['kg/día', 'supuesto', 'Incertidumbre del ritmo de cambio de peso cuando no hay ingesta registrada.'],
  energyFeedback: ['kcal/kg/día', 'supuesto', 'Cuánto baja el gasto por cada kg perdido (0 = apagado). Derivado de δ y γ de Hall (sin verificar).'],
  ratePriorSd: ['kg/día', 'supuesto', 'Contracción del ritmo de cambio de peso hacia 0 (0 = apagada): desviación típica del ritmo entre personas.'],
  fuseSlope: ['sí/no', 'supuesto', 'Combina el ritmo del balance con la pendiente del peso por inversa de la varianza.'],
  minDaysForIntake: ['días', 'supuesto', 'Días de alimentación completa necesarios para predecir con balance.'],
})

export const CALIBRATION_CONFIG = Object.freeze({
  window: 28, minWeighIns: 5, minSpanDays: 14, minMealDays: 7,
  stepKcal: 25, refreshDays: 7, maxOffsetRel: 0.35,
  priorSdRel: 0.17, processSdKcal: 20, overlapInflation: 4,
  selectionSdRel: 0.05, fallbackIntakeCv: 0.25, provisionalFormulaSdRel: 0.05,
  bodyFatSdRel: 0.035, waterSdRel: 0.009, waterPriorWeight: 8, targetWeighIns: 4,
  noInfoRateSd: 0.04, minDaysForIntake: 3, energyFeedback: 0, fuseSlope: false, ratePriorSd: 0,
})

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), i = Math.floor(s.length / 2); return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2 }
const isNum = (x) => typeof x === 'number' && Number.isFinite(x)


export function energyDensity(fatKg, model = HALL_UNVERIFIED) {
  const C = model.forbesC0 * model.rhoLKcal / model.rhoFKcal
  const p = C / (C + Math.max(0.5, fatKg))
  return 1 / ((1 - p) / model.rhoFKcal + p / model.rhoLKcal)
}

export function bodyFatFraction({ bmi, age, male }, model = HALL_UNVERIFIED) {
  const c = model.bodyFat
  return clamp((c.bmi * bmi + c.age * age + c.male * (male ? 1 : 0) + c.constant) / 100, 0.08, 0.55)
}



export function fitTrend(points) {
  const run = (pts) => {
    const n = pts.length, tm = mean(pts.map((p) => p.t)), ym = mean(pts.map((p) => p.kg))
    let sxx = 0, sxy = 0
    for (const p of pts) { sxx += (p.t - tm) ** 2; sxy += (p.t - tm) * (p.kg - ym) }
    const slope = sxx > 0 ? sxy / sxx : 0
    const resid = pts.map((p) => ({ t: p.t, r: p.kg - (ym + slope * (p.t - tm)) }))
    const sigma = n > 2 ? Math.sqrt(resid.reduce((s, x) => s + x.r ** 2, 0) / (n - 2)) : null
    return { n, tm, ym, sxx, slope, resid, sigma }
  }
  let fit = run(points)
  if (fit.sigma != null && fit.sigma > 0) {
    const kept = points.filter((p, i) => Math.abs(fit.resid[i].r) <= 2.5 * fit.sigma)
    if (kept.length >= 5 && kept.length < points.length) fit = run(kept)
  }
  const byDay = new Map(fit.resid.map((x) => [x.t, x.r]))
  let num = 0, den = 0, pairs = 0
  for (const [t, r] of byDay) if (byDay.has(t + 1)) { num += r * byDay.get(t + 1); den += r * r; pairs++ }
  const phi = pairs >= 5 && den > 0 ? clamp(num / den, 0, 0.8) : 0.5
  const inflation = Math.min(4, (1 + phi) / (1 - phi))
  return { ...fit, phi, inflation, varSlope: fit.sigma != null && fit.sxx > 0 ? fit.sigma ** 2 / fit.sxx * inflation : null }
}

const inWindow = (days, asOf, length) => days.filter((d) => d.t > asOf - length && d.t <= asOf)
const mealDays = (days) => days.filter((d) => d.mealsComplete === true && isNum(d.loggedKcal) && d.loggedKcal >= 0)

function intakeStats(days, cfg) {
  const xs = mealDays(days).map((d) => d.loggedKcal)
  if (!xs.length) return null
  const m = mean(xs)
  const fallback = cfg.fallbackIntakeCv * m
  const s2 = xs.length > 1 ? xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) : 0
  const k0 = 3
  const sd = Math.sqrt((k0 * fallback ** 2 + (xs.length - 1) * s2) / (k0 + xs.length - 1))
  return { n: xs.length, mean: m, sd }
}



export function observeExpenditure({ days, asOf, profile, firstT = null, config = CALIBRATION_CONFIG }) {
  const cfg = config
  const win = inWindow(days, asOf, cfg.window)
  const weights = win.filter((d) => isNum(d.weightKg)).map((d) => ({ t: d.t, kg: d.weightKg }))
  if (weights.length < cfg.minWeighIns) return { ok: false, reason: 'Pocos pesajes en la ventana.' }
  const span = Math.max(...weights.map((w) => w.t)) - Math.min(...weights.map((w) => w.t))
  if (span < cfg.minSpanDays) return { ok: false, reason: 'Los pesajes cubren pocos días.' }
  const intake = intakeStats(win, cfg)
  if (!intake || intake.n < cfg.minMealDays) return { ok: false, reason: 'Pocos días con alimentación completa.' }
  const formulaDays = win.filter((d) => isNum(d.formulaKcal))
  const complete = formulaDays.filter((d) => d.formulaComplete)
  const used = complete.length >= 3 ? complete : formulaDays
  if (!used.length) return { ok: false, reason: 'No hay estimación de gasto de la fórmula en la ventana.' }
  const formula = mean(used.map((d) => d.formulaKcal))

  const fit = fitTrend(weights)
  if (fit.varSlope == null) return { ok: false, reason: 'No se pudo estimar la pendiente.' }
  const levelKg = fit.ym + fit.slope * (asOf - fit.tm)
  const fatKg = bodyFatFraction(profile) * levelKg
  const rho = energyDensity(fatKg)
  const rhoSd = Math.abs(energyDensity(fatKg * (1 - cfg.bodyFatSdRel / bodyFatFraction(profile))) - energyDensity(fatKg * (1 + cfg.bodyFatSdRel / bodyFatFraction(profile)))) / 2
  const storage = rho * fit.slope
  const varStorage = rho ** 2 * fit.varSlope + (fit.slope * rhoSd) ** 2

  const start = Math.max(asOf - cfg.window + 1, firstT ?? -Infinity)
  const covered = asOf - start + 1
  const share = clamp(intake.n / covered, 0, 1)
  const varIntake = intake.sd ** 2 / intake.n + (cfg.selectionSdRel * intake.mean * (1 - share)) ** 2
  const provisional = complete.length < 3
  const varFormula = provisional ? (cfg.provisionalFormulaSdRel * formula) ** 2 : 0

  const effective = intake.mean - storage
  return {
    ok: true, effective, formula, formulaProvisional: provisional,
    offset: effective - formula, variance: varIntake + varStorage + varFormula,
    parts: { intakeMean: intake.mean, intakeDays: intake.n, share, slopeKgPerDay: fit.slope, weighIns: weights.length, rho, storage, sigmaKg: fit.sigma },
  }
}

export function initCalibration({ formulaKcal, profile = null, config = CALIBRATION_CONFIG }) {
  if (!isNum(formulaKcal) || formulaKcal <= 0) throw new Error('Se necesita una estimación de gasto de la fórmula para iniciar la calibración.')
  
  
  const u = config.priorUnderreport && profile?.bmi != null
    ? Math.min(config.priorUnderreport.cap, config.priorUnderreport.base + config.priorUnderreport.perBmi * Math.max(0, profile.bmi - 22)) : 0
  const offset = u ? -u * formulaKcal : 0
  return { version: CALIBRATION_VERSION, offset, variance: (config.priorSdRel * formulaKcal) ** 2, varAsOf: null, lastRevision: null, revisions: 0, prior: { underreport: u } }
}




export function reviseCalibration(state, observation, asOf, config = CALIBRATION_CONFIG) {
  const cfg = config
  let variance = state.variance
  if (state.varAsOf != null && asOf > state.varAsOf) variance += cfg.processSdKcal ** 2 * (asOf - state.varAsOf) / 7
  const base = { ...state, variance, varAsOf: asOf }
  const due = state.lastRevision == null || asOf - state.lastRevision >= cfg.refreshDays
  if (!due) return { state: base, applied: 0, due: false, reason: 'Aún no pasaron siete días desde la última revisión.' }
  if (!observation?.ok) return { state: base, applied: 0, due: true, reason: observation?.reason ?? 'Sin observación válida.' }

  const R = observation.variance * cfg.overlapInflation
  const K = variance / (variance + R)
  const delta = K * (observation.offset - state.offset)
  const cap = Math.min(cfg.maxOffsetRel * observation.formula, cfg.maxOffsetKcal ?? Infinity)
  const stepped = state.offset + clamp(delta, -cfg.stepKcal, cfg.stepKcal)
  const offset = clamp(stepped, -cap, cap)
  const applied = offset - state.offset
  const next = (1 - K) * variance + (delta - applied) ** 2 
  return {
    state: { ...base, offset, variance: next, lastRevision: asOf, revisions: state.revisions + 1 },
    applied, delta, gain: K, due: true, clamped: Math.abs(delta) > cfg.stepKcal + 1e-9 || Math.abs(stepped) > cap + 1e-9,
    reason: 'Revisión aplicada.',
  }
}

export const expenditureNow = (state, formulaKcal) => ({ kcal: formulaKcal + state.offset, sd: Math.sqrt(state.variance) })









export function prepareForecast({ days, asOf, state, profile, formulaKcal, config = CALIBRATION_CONFIG }) {
  const cfg = config
  const recent = days.filter((d) => d.t <= asOf)
  const w14 = inWindow(recent, asOf, 14).filter((d) => isNum(d.weightKg))
  if (!w14.length) return { ready: false, reason: 'No hay pesajes en los últimos 14 días.' }
  const w7 = w14.filter((d) => d.t > asOf - 7)
  const pts = w7.length >= 3 ? w7 : w14
  const anchor = pts.length >= 3 ? median(pts.map((d) => d.weightKg)) : mean(pts.map((d) => d.weightKg))
  const center = mean(pts.map((d) => d.t))

  const w28 = inWindow(recent, asOf, cfg.window).filter((d) => isNum(d.weightKg)).map((d) => ({ t: d.t, kg: d.weightKg }))
  let sigmaW = cfg.waterSdRel * anchor, trend = null
  if (w28.length >= 6) {
    trend = fitTrend(w28)
    if (trend.sigma != null) sigmaW = Math.sqrt((cfg.waterPriorWeight * sigmaW ** 2 + (w28.length - 2) * trend.sigma ** 2) / (cfg.waterPriorWeight + w28.length - 2))
  }
  const varAnchor = 1.2 * sigmaW ** 2 / pts.length
  const varTarget = 1.2 * sigmaW ** 2 / cfg.targetWeighIns

  const intake14 = intakeStats(inWindow(recent, asOf, 14), cfg)
  const intake = intake14 && intake14.n >= cfg.minDaysForIntake ? intake14 : intakeStats(inWindow(recent, asOf, cfg.window), cfg)
  const hasBalance = !!(intake && intake.n >= cfg.minDaysForIntake && isNum(formulaKcal) && state)
  let rho = null, rhoSd = 0, ee = null, basis = 'sin-ingesta'
  if (hasBalance) {
    const bf = bodyFatFraction(profile), fatKg = bf * anchor
    rho = energyDensity(fatKg)
    rhoSd = Math.abs(energyDensity(fatKg * (1 - cfg.bodyFatSdRel / bf)) - energyDensity(fatKg * (1 + cfg.bodyFatSdRel / bf))) / 2
    ee = formulaKcal + state.offset
    basis = state.revisions > 0 ? 'calibrado' : 'fórmula'
  }
  const feedback = cfg.energyFeedback ?? 0
  const tau = hasBalance && feedback > 0 ? rho / feedback : null
  const dist = (h) => asOf + h - 3 - center 
  const eff = (d) => (tau ? tau * (1 - Math.exp(-d / tau)) : d)

  
  const rateFor = (intakeMean, horizon, fixed) => {
    const rate = (intakeMean - ee) / rho
    const varIntake = (fixed ? 0 : intake.sd ** 2 / intake.n) + intake.sd ** 2 / Math.min(horizon, 7) + (cfg.selectionSdRel * intakeMean) ** 2
    return { rate, varRate: (state.variance + varIntake) / rho ** 2 + (rate * rhoSd / rho) ** 2 }
  }
  return {
    ready: true, anchor, center, basis, expenditureKcal: ee, intakeKcal: intake?.mean ?? null, hasBalance, density: rho,
    at(horizon, { intakeKcal = null } = {}) {
      const distance = dist(horizon)
      let rate = 0, varRate = cfg.noInfoRateSd ** 2
      if (hasBalance) {
        ;({ rate, varRate } = rateFor(intake.mean, horizon, false))
        if (cfg.fuseSlope && trend?.varSlope > 0) {
          const wb = 1 / varRate, ws = 1 / trend.varSlope
          rate = (rate * wb + trend.slope * ws) / (wb + ws); varRate = 1 / (wb + ws)
        }
        if (cfg.ratePriorSd > 0) { 
          const v0 = cfg.ratePriorSd ** 2
          rate = rate * v0 / (v0 + varRate); varRate = 1 / (1 / varRate + 1 / v0)
        }
        if (intakeKcal != null) { 
          const shifted = rateFor(intakeKcal, horizon, true)
          rate += shifted.rate - (intake.mean - ee) / rho
          varRate = Math.max(varRate - intake.sd ** 2 / intake.n / rho ** 2, shifted.varRate)
        }
      }
      const d = eff(distance)
      return { ready: true, point: anchor + rate * d, sd: Math.sqrt(varAnchor + varTarget + d ** 2 * varRate), anchor, rate, distance, basis, expenditureKcal: ee, intakeKcal: intake?.mean ?? null }
    },
  }
}

export function predictWeight(args) {
  const prep = prepareForecast(args)
  return prep.ready ? prep.at(args.horizon) : prep
}
