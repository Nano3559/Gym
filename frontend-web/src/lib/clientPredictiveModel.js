// Modelo predictivo basado en el seguimiento de la propia aplicación.
//
// No usa DIETFITS ni datos externos. Es regresión SUPERVISADA: la etiqueta es
// el cambio de peso realmente observado entre dos fechas del seguimiento, y
// las características son las que la app ya registra (balance de comidas,
// sesiones de rutina, proteína y completitud del diario).
//
// El ajuste es Ridge con un prior fisiológico: en lugar de penalizar hacia
// cero, penaliza hacia coeficientes derivados de la energía (7700 kcal ≈ 1 kg
// de grasa) y del sentido común de entrenamiento. Eso mantiene respuestas
// lógicas cuando un cliente tiene pocas semanas registradas.
//
// Uso real: las mismas funciones pueden entrenarse con los datos Supabase del
// cliente. La demo usa datos ficticios con EXACTAMENTE la misma forma.

import { MET_ACTIVITIES } from './energyData.js'

export const MODEL_VERSION = 'app-tracking-ridge-v1'
export const KCAL_PER_KG_FAT = 7700
export const WEEKS_PER_MONTH = 52 / 12
export const MAX_MONTHS = 60

// Unidades elegidas a propósito para que todos los coeficientes sean
// comparables y el prior tenga significado físico.
export const FEATURES = Object.freeze([
  'deficit100kcal', // (gasto − ingesta) / 100, en kcal/día
  'strengthHours', // horas/semana de fuerza
  'strengthTons', // toneladas/semana (series × reps × kg / 1000)
  'proteinPerKg', // gramos de proteína por kg de peso corporal
  'adherence', // fracción de días elegibles de la semana (0–1)
])

// kg/semana por unidad de cada característica. El de déficit viene de
// 100 kcal/día × 7 días / 7700 kcal/kg ≈ 0,0909 kg/semana.
export const PHYSIOLOGICAL_PRIOR = Object.freeze({
  intercept: 0,
  deficit100kcal: 100 * 7 / KCAL_PER_KG_FAT,
  strengthHours: 0.01,
  strengthTons: 0.005,
  proteinPerKg: 0,
  adherence: 0.02,
})

// Regularización por coeficiente: el déficit queda muy cerca de la física;
// el resto puede aprender del cliente pero sin dispararse con pocas muestras.
export const LAMBDA = Object.freeze({
  intercept: 0.1,
  deficit100kcal: 20,
  strengthHours: 5,
  strengthTons: 5,
  proteinPerKg: 5,
  adherence: 5,
})

const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const round = (value, digits = 4) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null
const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length

function solveLinearSystem(matrix, rhs) {
  const n = rhs.length
  const m = matrix.map((row, i) => [...row, rhs[i]])
  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r
    if (Math.abs(m[pivot][col]) < 1e-12) continue
    ;[m[col], m[pivot]] = [m[pivot], m[col]]
    const divisor = m[col][col]
    for (let c = col; c <= n; c++) m[col][c] /= divisor
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const factor = m[r][col]
      if (!factor) continue
      for (let c = col; c <= n; c++) m[r][c] -= factor * m[col][c]
    }
  }
  return m.map((row) => row[n])
}

export function vectorFor(features) {
  return [1, ...FEATURES.map((name) => Number(features[name]))]
}

export function predictWeeklyRate(model, features) {
  const vector = vectorFor(features)
  if (vector.some((value) => !Number.isFinite(value))) return null
  const rate = model.coefficients.reduce((sum, coefficient, i) => sum + coefficient * vector[i], 0)
  return clamp(rate, -0.5, 0.5) // kg/semana; positivo = bajar peso
}

function mae(rows, model) {
  if (!rows.length) return null
  return mean(rows.map((row) => Math.abs(predictWeeklyRate(model, row.features) - row.observedKgWeek)))
}

/**
 * Ajuste supervisado por Ridge con prior.
 * @param {Array<{features:object, observedKgWeek:number}>} train
 * @param {object} [options] valid/test para métricas; lambda por coeficiente
 */
export function fitTrackingModel(train, options = {}) {
  if (!Array.isArray(train) || train.length < 3) throw new Error('Se necesitan al menos 3 semanas observadas para entrenar.')
  const lambdas = [LAMBDA.intercept, ...FEATURES.map((name) => LAMBDA[name])]
  const prior = [PHYSIOLOGICAL_PRIOR.intercept, ...FEATURES.map((name) => PHYSIOLOGICAL_PRIOR[name])]
  const n = prior.length
  const xtx = Array.from({ length: n }, () => Array(n).fill(0))
  const xty = Array(n).fill(0)
  for (const row of train) {
    const x = vectorFor(row.features)
    const y = Number(row.observedKgWeek)
    if (!Number.isFinite(y) || x.some((v) => !Number.isFinite(v))) throw new Error('Hay semanas con datos incompletos; no se puede entrenar.')
    for (let i = 0; i < n; i++) {
      xty[i] += x[i] * y
      for (let j = 0; j < n; j++) xtx[i][j] += x[i] * x[j]
    }
  }
  for (let i = 0; i < n; i++) {
    xtx[i][i] += lambdas[i]
    xty[i] += lambdas[i] * prior[i]
  }
  const coefficients = solveLinearSystem(xtx, xty)
  const model = {
    version: MODEL_VERSION,
    features: [...FEATURES],
    coefficients: coefficients.map((value) => round(value, 6)),
    prior: prior.map((value) => round(value, 6)),
    lambda: lambdas,
    trainedWeeks: train.length,
  }
  const metrics = {
    trainMae: round(mae(train, model)),
    validationMae: options.validation?.length ? round(mae(options.validation, model)) : null,
    testMae: options.test?.length ? round(mae(options.test, model)) : null,
    priorTestMae: options.test?.length
      ? round(mean(options.test.map((row) => Math.abs(predictWeeklyRate({ coefficients: prior }, row.features) - row.observedKgWeek))))
      : null,
    testWeeks: options.test?.length ?? 0,
  }
  return { model, metrics }
}

/**
 * Parte el cambio de peso mensual en grasa y masa magra.
 * Regla docente explicable: más proteína y más fuerza favorecen retener/ganar
 * masa magra. No es una predicción clínica de composición corporal.
 */
export function partitionMonthlyRates(weeklyKgWeek, { proteinPerKg = 1.2, strengthSessions = 0 } = {}) {
  const weight = weeklyKgWeek * WEEKS_PER_MONTH
  const protein = clamp(Number(proteinPerKg) || 1.2, 0.6, 2.5)
  const sessions = clamp(Number(strengthSessions) || 0, 0, 7)
  if (weight >= 0) {
    // Se pierde grasa y algo de masa magra; la grasa perdida debe ser mayor
    // que el peso neto para compensar esa masa magra. Así fat + lean = weight.
    const leanLossFraction = clamp(0.45 - 0.06 * (protein - 1) - 0.03 * sessions, 0.1, 0.5)
    const lean = -weight * leanLossFraction
    return {
      weight: round(weight),
      fat: round(weight - lean), // positivo = se pierde grasa
      lean: round(lean), // negativo = se pierde masa magra
      leanLossFraction: round(leanLossFraction, 3),
    }
  }
  const gain = -weight
  const leanFraction = clamp(0.3 + 0.12 * (protein - 1.2) + 0.05 * sessions, 0.2, 0.75)
  const lean = gain * leanFraction
  return {
    weight: round(weight),
    fat: round(weight - lean), // negativo = se gana grasa
    lean: round(lean), // positivo = se gana masa magra
    leanFraction: round(leanFraction, 3),
  }
}

export function monthsToGoal(rateKgMonth, amountKg) {
  const amount = Number(amountKg)
  if (!Number.isFinite(amount) || amount <= 0) return { months: null, reason: 'Indica una cantidad objetivo mayor que cero.' }
  if (!Number.isFinite(rateKgMonth) || rateKgMonth <= 0.01) {
    return { months: null, reason: 'Con este plan no se avanza en la dirección de la meta. Ajusta la alimentación o la rutina.' }
  }
  const months = amount / rateKgMonth
  if (months > MAX_MONTHS) {
    return { months: MAX_MONTHS, capped: true, reason: `Al ritmo actual tardaría más de ${MAX_MONTHS} meses; se muestra el límite de la demo.` }
  }
  return { months: round(months, 1), capped: false, reason: null }
}

export function buildTrajectory(rateKgMonth, months, limit = 12) {
  if (!Number.isFinite(rateKgMonth) || !Number.isFinite(months)) return []
  return Array.from({ length: Math.min(Math.ceil(months), limit) }, (_, i) => ({
    month: i + 1,
    changeKg: round(rateKgMonth * (i + 1)),
  }))
}

/** Gasto estimado de un plan futuro con la misma fórmula de la app. */
export function estimatePlanExpenditure({ weightKg, heightCm, age, sex, factor = 1.4, strengthMinutes = 0, cardioMinutes = 0 }) {
  const kg = Number(weightKg)
  const height = Number(heightCm)
  const years = Number(age)
  if (![kg, height, years].every(Number.isFinite) || !['male', 'female'].includes(sex)) return null
  const rest24 = 10 * kg + 6.25 * height - 5 * years + (sex === 'male' ? 5 : -161)
  const base = rest24 * factor
  const ratePerMinute = base / 1440
  const net = (minutes, met) => {
    if (!Number.isFinite(minutes) || minutes <= 0) return 0
    const gross = met * 3.5 * kg / 200 * minutes
    return Math.max(0, gross - ratePerMinute * minutes)
  }
  const strengthMet = MET_ACTIVITIES['02054'].met
  const cardioMet = MET_ACTIVITIES['17190'].met
  // Los minutos son acumulados de toda la semana: se reparten entre 7 días
  // para poder compararlos con la ingesta diaria, igual que el balance real.
  const daysPerWeek = 7
  const strengthExercise = net(strengthMinutes, strengthMet) / daysPerWeek
  const cardioExercise = net(cardioMinutes, cardioMet) / daysPerWeek
  return {
    resting24: round(rest24, 1),
    base: round(base, 1),
    strengthExercise: round(strengthExercise, 1),
    cardioExercise: round(cardioExercise, 1),
    total: round(base + strengthExercise + cardioExercise, 1),
  }
}

/** Características del plan que introduce el usuario en la demo. */
export function featuresFromPlan({ expenditureKcal, intakeKcal, strengthMinutes, strengthTons, proteinPerKg, adherence = 1 }) {
  const deficit = Number(expenditureKcal) - Number(intakeKcal)
  return {
    deficit100kcal: round(deficit / 100, 4),
    strengthHours: round(Number(strengthMinutes) / 60, 4),
    strengthTons: round(Number(strengthTons) / 1000, 4),
    proteinPerKg: round(Number(proteinPerKg), 4),
    adherence: round(Number(adherence), 4),
  }
}
