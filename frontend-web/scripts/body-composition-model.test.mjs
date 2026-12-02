import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MODEL_VERSION,
  DATASET_INFO,
  buildFeatureVector,
  predictMonthlyRate,
  estimateMonths,
  buildTrajectory,
  modelSummary,
  predictiveModel,
} from '../src/lib/bodyCompositionModel.js'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const profile = {
  sex: 'female', diet: 'balanced', bmi: 28, kcal: 2100,
  protein: 90, carbs: 220, fat: 70, activity: 30, bodyFatPct: 32,
}

// 1. El artefacto es de investigación, no contiene filas ni datos personales.
assert.equal(predictiveModel.deployable, false)
assert.equal(predictiveModel.scope, 'research_teaching_demo')
assert.equal(DATASET_INFO.includedInRepository, false)
assert.equal(MODEL_VERSION, 'body-composition-teaching-v1')
assert.ok(!('rows' in predictiveModel), 'el artefacto no debe incluir filas crudas')
const artifactText = readFileSync(resolve(root, 'src/data/bodyCompositionModel.json'), 'utf8')
assert.ok(!/"study_id"\s*:/.test(artifactText), 'el artefacto no debe contener registros con study_id')
assert.ok(!artifactText.includes('100112'), 'el artefacto no debe contener participantes')
assert.ok(existsSync(resolve(root, '../research/hito4-ml/train-body-composition.mjs')))

// 2. Las tres aspiraciones y los cuatro modelos están presentes.
for (const goalId of ['weightLossRate', 'fatLossRate', 'leanGainRate']) {
  const target = predictiveModel.targets[goalId]
  assert.ok(target, `falta el objetivo ${goalId}`)
  for (const modelId of ['ridge', 'mlp']) {
    assert.ok(target[modelId].test.nTest > 0)
    assert.equal(target[modelId].coefficients?.length ?? target[modelId].w1?.[0]?.length, predictiveModel.featureSets[goalId].length)
    assert.equal(target.normalization.mean.length, buildFeatureVector(profile, goalId).length)
  }
}

// 3. La inferencia Ridge es reproducible a partir de los coeficientes publicados.
const goalId = 'weightLossRate'
const target = predictiveModel.targets[goalId]
const raw = buildFeatureVector(profile, goalId)
const z = raw.map((value, i) => Math.max(-3, Math.min(3, (value - target.normalization.mean[i]) / target.normalization.std[i])))
const expectedRidge = target.ridge.intercept + target.ridge.coefficients.reduce((sum, c, i) => sum + c * z[i], 0)
const ridgeResult = predictMonthlyRate({ goalId, modelId: 'ridge', profile })
assert.ok(Math.abs(ridgeResult.rate - expectedRidge) < 0.0002)

// 4. La red neuronal devuelve un número finito y distinto de Ridge.
const mlpResult = predictMonthlyRate({ goalId, modelId: 'mlp', profile })
assert.ok(Number.isFinite(mlpResult.rate))
assert.notEqual(mlpResult.rate, ridgeResult.rate)

// 5. El seguimiento usa el ritmo semanal y solo aplica a peso corporal.
const tracked = predictMonthlyRate({ goalId, modelId: 'tracking', profile, observedRateKgWeek: 0.4 })
assert.ok(Math.abs(tracked.rate - 0.4 * 52 / 12) < 0.0002)
const trackedFat = predictMonthlyRate({ goalId: 'fatLossRate', modelId: 'tracking', profile, observedRateKgWeek: 0.4 })
assert.equal(trackedFat.rate, null)
assert.match(trackedFat.reason, /seguimiento/)

// 6. Meses: inversión correcta, banda y límites.
assert.deepEqual(estimateMonths({ rate: 0.5, amount: 6 }), { months: 12, capped: false, reason: null })
assert.equal(estimateMonths({ rate: 0.5, amount: 6, radius: 0.1 }).lowMonths, 10)
assert.equal(estimateMonths({ rate: 0.5, amount: 6, radius: 0.1 }).highMonths, 15)
assert.equal(estimateMonths({ rate: 0.01, amount: 6 }).months, null)
assert.equal(estimateMonths({ rate: 0.5, amount: 0 }).months, null)
assert.equal(estimateMonths({ rate: 0.05, amount: 10 }).capped, true)

// 7. Trayectoria acotada a 12 meses y índices correctos.
const trajectory = buildTrajectory(0.5, 24)
assert.equal(trajectory.length, 12)
assert.equal(trajectory.at(-1).month, 12)
assert.equal(trajectory.at(-1).changeKg, 6)

// 8. El resumen expone métricas reales del test.
const summary = modelSummary(goalId, 'ridge')
assert.ok(summary.mae > 0)
assert.ok(summary.nTest > 0)
assert.equal(summary.label, `Ridge (α=${target.ridge.alpha})`)

console.log('body-composition-model: OK')
