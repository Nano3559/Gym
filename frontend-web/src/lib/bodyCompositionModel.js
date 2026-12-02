// Inferencia del modelo predictivo docente. Funciones puras, sin React ni
// Supabase. Los coeficientes viven en src/data/bodyCompositionModel.json y
// fueron generados por research/hito4-ml/train-body-composition.mjs.

import artifact from '../data/bodyCompositionModel.json' with { type: 'json' }

export const MODEL_VERSION = artifact.version
export const MODEL_SCOPE = artifact.scope
export const DATASET_INFO = artifact.dataset

export const MODEL_OPTIONS = [
  { id: 'ridge', label: 'Regresión Ridge', detail: 'Machine learning supervisado: regresión lineal regularizada.' },
  { id: 'mlp', label: 'Red neuronal (MLP)', detail: 'Perceptrón de una capa oculta con seis neuronas.' },
  { id: 'baseline', label: 'Referencia poblacional', detail: 'Ritmo medio observado en entrenamiento, sin usar perfil.' },
  { id: 'tracking', label: 'Seguimiento del cliente', detail: 'Ritmo real de pesajes de la app, solo para peso corporal.' },
]

export const GOAL_OPTIONS = [
  { id: 'weightLossRate', label: 'Bajar de peso', needsBodyFat: false },
  { id: 'fatLossRate', label: 'Perder masa grasa', needsBodyFat: true },
  { id: 'leanGainRate', label: 'Ganar masa magra', needsBodyFat: true },
]

const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const round = (value, digits = 2) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null

export function buildFeatureVector(profile, goalId) {
  const names = artifact.featureSets[goalId]
  const values = {
    bmi: profile.bmi,
    sexMale: profile.sex === 'male' ? 1 : 0,
    lowCarb: profile.diet === 'lowCarb' ? 1 : 0,
    kcal1000: profile.kcal / 1000,
    protein10: profile.protein / 10,
    carb100: profile.carbs / 100,
    fat10: profile.fat / 10,
    activity10: profile.activity / 10,
    baselineFatPct: profile.bodyFatPct,
  }
  return names.map((name) => values[name])
}

export function predictMonthlyRate({ goalId, modelId, profile, observedRateKgWeek = null }) {
  const target = artifact.targets[goalId]
  if (!target) return { rate: null, reason: 'Objetivo no reconocido.' }
  if (modelId === 'baseline') return { rate: target.baselineRate, source: 'baseline' }
  if (modelId === 'tracking') {
    if (goalId !== 'weightLossRate') {
      return { rate: null, reason: 'El seguimiento solo registra peso corporal; para grasa o masa magra usa otro modelo.' }
    }
    if (!Number.isFinite(observedRateKgWeek)) {
      return { rate: null, reason: 'Falta el ritmo semanal observado en el seguimiento.' }
    }
    return { rate: round(observedRateKgWeek * 52 / 12, 4), source: 'tracking' }
  }
  const model = target[modelId]
  if (!model) return { rate: null, reason: 'Modelo no reconocido.' }
  const names = artifact.featureSets[goalId]
  const raw = buildFeatureVector(profile, goalId)
  if (raw.some((value) => !Number.isFinite(value))) {
    return { rate: null, reason: `Faltan datos del perfil: ${names.join(', ')}.` }
  }
  const z = raw.map((value, i) => clamp((value - target.normalization.mean[i]) / target.normalization.std[i], -3, 3))
  let rate
  if (modelId === 'ridge') {
    rate = model.intercept + model.coefficients.reduce((sum, coefficient, i) => sum + coefficient * z[i], 0)
  } else {
    const hidden = model.w1.map((weights, j) => Math.tanh(weights.reduce((sum, w, i) => sum + w * z[i], 0) + model.b1[j]))
    rate = model.w2.reduce((sum, w, j) => sum + w * hidden[j], 0) + model.b2
  }
  return { rate: round(rate, 4), source: modelId }
}

export function estimateMonths({ rate, amount, radius = null, maxMonths = 60 }) {
  if (!Number.isFinite(amount) || amount <= 0) return { months: null, reason: 'Define una cantidad objetivo mayor que cero.' }
  if (!Number.isFinite(rate) || rate <= 0.02) {
    return { months: null, reason: 'El ritmo estimado no avanza en la dirección de la meta; no se puede estimar una fecha.' }
  }
  const months = amount / rate
  const result = { months: round(months, 1), capped: false, reason: null }
  if (Number.isFinite(radius) && radius > 0) {
    result.lowMonths = round(Math.min(amount / (rate + radius), maxMonths), 1)
    const high = amount / Math.max(rate - radius, 0.02)
    result.highMonths = high > maxMonths ? maxMonths : round(high, 1)
    result.bandCapped = high > maxMonths
  }
  if (months > maxMonths) {
    result.months = maxMonths
    result.capped = true
    result.reason = `El ritmo estimado tardaría más de ${maxMonths} meses; se muestra el límite de la demo.`
  }
  return result
}

export function buildTrajectory(rate, months, limit = 12) {
  if (!Number.isFinite(rate) || !Number.isFinite(months)) return []
  const end = Math.min(Math.ceil(months), limit)
  return Array.from({ length: end }, (_, i) => ({ month: i + 1, changeKg: round(rate * (i + 1)) }))
}

export function modelSummary(goalId, modelId) {
  const target = artifact.targets[goalId]
  if (!target) return null
  if (modelId === 'baseline') {
    return { label: 'Referencia poblacional', mae: target.ridge.test.baselineMae, r2: null, alpha: null, radius90: null, nTest: target.counts.test }
  }
  if (modelId === 'tracking') {
    return { label: 'Seguimiento del cliente', mae: null, r2: null, alpha: null, radius90: null, nTest: null }
  }
  const model = target[modelId]
  if (!model) return null
  return {
    label: modelId === 'ridge' ? `Ridge (α=${model.alpha})` : `Red neuronal (${model.hidden} neuronas)`,
    mae: model.test.mae,
    r2: model.test.r2,
    alpha: model.alpha ?? null,
    radius90: model.radius90,
    nTest: model.test.nTest,
  }
}

export function radiusFor(goalId, modelId) {
  const target = artifact.targets[goalId]
  return target && target[modelId] ? target[modelId].radius90 : null
}

export { artifact as predictiveModel }
