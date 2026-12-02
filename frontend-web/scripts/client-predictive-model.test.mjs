import assert from 'node:assert/strict'
import {
  MODEL_VERSION,
  FEATURES,
  PHYSIOLOGICAL_PRIOR,
  predictWeeklyRate,
  partitionMonthlyRates,
  monthsToGoal,
  buildTrajectory,
  estimatePlanExpenditure,
  featuresFromPlan,
} from '../src/lib/clientPredictiveModel.js'
import {
  DEFAULT_PLAN,
  createRoutinePredictiveData,
  weeklyObservations,
  splitWeeks,
  trainFromData,
  predictPlan,
  compareScenarios,
} from '../src/demo/routinePredictiveData.js'

const DEMO_NOW = Date.UTC(2026, 10, 17, 12)
const data = createRoutinePredictiveData(DEMO_NOW)
const fitted = trainFromData(data)

// 1. El modelo es supervisado, versionado y usa solo entradas de la app.
assert.equal(MODEL_VERSION, 'app-tracking-ridge-v1')
assert.deepEqual([...FEATURES], ['deficit100kcal', 'strengthHours', 'strengthTons', 'proteinPerKg', 'adherence'])
assert.ok(Math.abs(PHYSIOLOGICAL_PRIOR.deficit100kcal - 100 * 7 / 7700) < 1e-9)
assert.equal(data.weights.length, 84)
assert.equal(data.meals.length, 168)
assert.ok(data.sessions.some((session) => session.exercises.length > 0))
assert.ok(data.sessions.every((session) => !session.exercises.length || session.exercises.every((entry) => 'loadKg' in entry)))

// 2. Las etiquetas semanales son el cambio real de 7 días y son lógicas.
const rows = weeklyObservations(data)
assert.equal(rows.length, 11)
for (const row of rows) {
  assert.ok(Number.isFinite(row.observedKgWeek))
  assert.ok(row.observedKgWeek > 0.25 && row.observedKgWeek < 0.55, `ritmo raro en semana ${row.week}: ${row.observedKgWeek}`)
  assert.ok(row.deficitKcalDay > 300 && row.deficitKcalDay < 560)
  assert.ok(row.proteinPerKg > 1 && row.proteinPerKg < 1.5)
  assert.equal(row.adherence, 1)
}
const split = splitWeeks(rows)
assert.deepEqual([split.train.length, split.validation.length, split.test.length], [7, 2, 2])

// 3. El ajuste es estable y las métricas son finitas.
assert.equal(fitted.model.version, MODEL_VERSION)
assert.equal(fitted.model.coefficients.length, FEATURES.length + 1)
assert.ok(fitted.model.coefficients.every(Number.isFinite))
assert.ok(fitted.metrics.trainMae < 0.05)
assert.ok(fitted.metrics.testMae < 0.08)
assert.ok(fitted.metrics.priorTestMae !== null)
assert.equal(fitted.metrics.testWeeks, 2)
assert.equal(predictWeeklyRate(fitted.model, { deficit100kcal: Number.NaN }), null)

// 4. La repartición conserva la masa y rewarded proteína/fuerza.
const loss = partitionMonthlyRates(0.4, { proteinPerKg: 1.2, strengthSessions: 4 })
assert.ok(Math.abs(loss.fat + loss.lean - loss.weight) < 0.01)
assert.ok(loss.fat > 0 && loss.lean < 0)
const lessStrength = partitionMonthlyRates(0.4, { proteinPerKg: 1.2, strengthSessions: 0 })
assert.ok(lessStrength.lean < loss.lean, 'sin fuerza se pierde más masa magra')
const moreProtein = partitionMonthlyRates(0.4, { proteinPerKg: 1.8, strengthSessions: 4 })
assert.ok(moreProtein.lean > loss.lean, 'más proteína protege masa magra')
const gain = partitionMonthlyRates(-0.4, { proteinPerKg: 1.6, strengthSessions: 4 })
assert.ok(Math.abs(gain.fat + gain.lean - gain.weight) < 0.01)
assert.ok(gain.lean > 0 && gain.fat < 0)

// 5. Meses: inversión, límite y rechazo de ritmos que no avanzan.
assert.deepEqual(monthsToGoal(0.5, 6), { months: 12, capped: false, reason: null })
assert.equal(monthsToGoal(-0.1, 2).months, null)
assert.equal(monthsToGoal(0.01, 2).months, null)
assert.equal(monthsToGoal(0.01, 2).capped, undefined)
assert.equal(monthsToGoal(0.02, 6).capped, true)
assert.equal(buildTrajectory(0.5, 24).length, 12)

// 6. Gasto del plan: los minutos semanales se reparten entre 7 días.
estimatePlanExpenditure({ weightKg: 80, heightCm: 165, age: 31, sex: 'female' })
const withExercise = estimatePlanExpenditure({ weightKg: 80, heightCm: 165, age: 31, sex: 'female', strengthMinutes: 70 })
assert.ok(withExercise.strengthExercise > 0)
assert.ok(withExercise.strengthExercise > 0 && withExercise.strengthExercise < 50, '70 min/semana no pueden ser 70 min/día')
assert.equal(estimatePlanExpenditure({ weightKg: 80, heightCm: 165, age: 31, sex: 'otro' }), null)

// 7. Predicción de un plan y escenarios con respuestas logicas.
const plan = predictPlan(data, fitted, DEFAULT_PLAN)
assert.ok(plan.deficitKcalDay > 300 && plan.deficitKcalDay < 550)
assert.ok(plan.weeklyKgWeek > 0.25 && plan.weeklyKgWeek < 0.55)
assert.ok(plan.timing.months > 2 && plan.timing.months < 6)
assert.ok(plan.trajectory.length > 0)
const scenarios = compareScenarios(data, fitted, DEFAULT_PLAN)
assert.deepEqual(scenarios.map((s) => s.id), ['full', 'noStrength', 'sameDiet'])
const noStrength = scenarios.find((s) => s.id === 'noStrength')
assert.ok(noStrength.result.weeklyKgWeek < plan.weeklyKgWeek)
assert.ok(noStrength.result.partition.leanLossFraction > plan.partition.leanLossFraction)
const surplus = predictPlan(data, fitted, { ...DEFAULT_PLAN, intakeKcal: 2900, goalId: 'leanGainRate', amountKg: 2 })
assert.ok(surplus.partition.lean > 0)
assert.ok(surplus.timing.months > 0)

// 8. Características con nombres claros y sin escalas escondidas.
const features = featuresFromPlan({ expenditureKcal: 2200, intakeKcal: 1800, strengthMinutes: 180, strengthTons: 3000, proteinPerKg: 1.4, adherence: 0.9 })
assert.equal(features.deficit100kcal, 4)
assert.equal(features.strengthHours, 3)
assert.equal(features.strengthTons, 3)
assert.equal(features.proteinPerKg, 1.4)
assert.equal(features.adherence, 0.9)

console.log('OK: modelo supervisado de la app, etiquetas semanales, reparto conservado, escenarios y métricas')
