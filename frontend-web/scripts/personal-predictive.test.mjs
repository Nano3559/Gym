import assert from 'node:assert/strict'
import {
  fetchPersonalTracking,
  planFromPersonalData,
  trainPersonalModel,
  weeklyObservationsFor,
} from '../src/lib/personalPredictiveData.js'
import { shiftDay } from '../src/lib/projectionData.js'

const timezone = 'America/La_Paz'
const startDay = '2026-10-01'
const profile = {
  user_id: 'socio-prueba',
  height_cm: 170,
  activity_level: 'light',
  formula_sex: 'male',
  timezone,
  estimates_paused: false,
  updated_at: '2026-09-01T00:00:00Z',
}

function buildTracking({ weeks = 5, includeMeals = true } = {}) {
  const weights = []
  const meals = []
  const sessions = []
  const annotations = []
  for (let week = 0; week <= weeks; week++) {
    const day = shiftDay(startDay, week * 7)
    weights.push({
      id: `w-${week}`,
      weight_kg: 80 - week * 0.4,
      measured_at: `${day}T12:00:00Z`,
      created_at: `${day}T12:00:00Z`,
    })
    if (week === weeks) break
    for (let offset = 0; offset < 7; offset++) {
      const mealDay = shiftDay(day, offset)
      if (includeMeals && offset < 5) {
        meals.push({
          id: `m-${week}-${offset}`,
          consumed_at: `${mealDay}T13:00:00Z`,
          confirmation: 'confirmed',
          es_comida: true,
          calorias: 1800,
          proteinas_g: 110,
        })
      }
      if (offset === 1 || offset === 3 || offset === 5) {
        sessions.push({
          id: `s-${week}-${offset}`,
          routine_title: 'Fullbody',
          occurred_at: `${mealDay}T08:00:00Z`,
          started_at: `${mealDay}T08:00:00Z`,
          completed_at: `${mealDay}T08:45:00Z`,
          session_status: 'completed',
          duration_sec: 2700,
          active_sec: 2400,
          rest_sec: 300,
          preparation_sec: 0,
          paused_sec: 0,
          exercises: [
            { exerciseId: 'squat', set: 1, reps: 10, durationSec: 0, loadKg: 40 },
            { exerciseId: 'deadlift', set: 1, reps: 10, durationSec: 0, loadKg: 50 },
          ],
        })
        annotations.push({ session_id: `s-${week}-${offset}`, activity_code: '02054' })
      }
    }
  }
  return {
    now: Date.parse('2026-11-17T12:00:00Z'),
    asOf: '2026-11-16',
    startDay,
    timezone,
    profile,
    birthDate: '1995-01-01',
    weights,
    meals,
    sessions,
    annotations,
    estimates: [],
    statuses: [],
  }
}

const synthetic = buildTracking()
const rows = weeklyObservationsFor(synthetic)
assert.equal(rows.length, 5, 'debe descubrir cinco semanas a partir de seis pesajes')
for (const row of rows) {
  for (const value of [row.deficitKcalDay, row.intakeKcal, row.proteinPerKg, row.observedKgWeek, ...Object.values(row.features)]) {
    assert.ok(Number.isFinite(value), `valor no finito en la semana ${row.week}`)
  }
  assert.equal(row.strengthSessions, 3, 'las tres sesiones de fuerza de cada semana deben contarse')
  assert.equal(row.adherence, 0.714, 'solo cinco días tienen comidas confirmadas')
  assert.ok(row.intakeKcal > 1790 && row.intakeKcal < 1810, 'la ingesta media debe salir de las comidas reales')
  assert.ok(row.strengthTons > 0, 'el tonelaje debe salir de las series con carga')
}
assert.equal(rows[0].observedKgWeek, 0.4, 'la etiqueta es el cambio real entre pesajes')

const trained = trainPersonalModel(synthetic)
assert.equal(trained.ready, true)
assert.equal(trained.rows.length, 5)
assert.equal(trained.split.train.length, 3, 'con cinco semanas entrenan tres y prueban dos')
assert.equal(trained.split.test.length, 2)
assert.equal(trained.model.coefficients.length, 6)
assert.equal(trained.currentWeight, 78, 'el peso actual es el último pesaje real')

const plan = planFromPersonalData(synthetic, trained, {
  goalId: 'weightLossRate', amountKg: 4, intakeKcal: 2000, strengthSessions: 1,
  minutesPerStrength: 30, cardioSessions: 0, minutesPerCardio: 20, proteinPerKg: 1,
})
assert.equal(plan.intakeKcal, 1800, 'la ingesta del plan debe venir de los registros del socio')
assert.equal(plan.strengthSessions, 3, 'las sesiones del plan deben venir de sus rutinas')
assert.equal(plan.minutesPerStrength, 45)
assert.ok(plan.proteinPerKg > 1, 'la proteína del plan debe venir de sus comidas')
assert.equal(plan.amountKg, 4, 'la meta la elige el usuario, no los datos')

const withoutMeals = buildTracking({ includeMeals: false })
assert.equal(weeklyObservationsFor(withoutMeals).length, 0, 'sin comidas confirmadas no se inventan semanas')
assert.equal(trainPersonalModel(withoutMeals).ready, false)
assert.equal(weeklyObservationsFor(buildTracking({ weeks: 1 })).length, 1, 'dos pesajes separados por una semana dan una etiqueta')
assert.equal(trainPersonalModel(buildTracking({ weeks: 1 })).ready, false, 'una sola semana no basta para entrenar')

// Día anulado con calorías enormes: no debe contaminar la ingesta.
const withVoid = buildTracking()
withVoid.meals.push({
  id: 'void', consumed_at: '2026-10-02T20:00:00Z', confirmation: 'void',
  es_comida: true, calorias: 99999, proteinas_g: 9999,
})
assert.ok(weeklyObservationsFor(withVoid)[0].intakeKcal < 1810, 'una comida anulada no debe subir la ingesta')

// El adaptador descarga por ventanas y deduplica filas repetidas.
const rpcCalls = []
const fakeClient = {
  auth: { getSession: async () => ({ data: { session: { user: { id: 'socio-prueba' } } } }) },
  from: (table) => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({ data: table === 'progress_profiles' ? profile : { nombre: 'Socio', fecha_nacimiento: '1995-01-01' } }),
      }),
    }),
  }),
  rpc: async (_name, params) => {
    rpcCalls.push(params)
    const from = params.p_start
    return {
      data: {
        read_at: '2026-11-17T00:00:00Z',
        meals: [{ ...synthetic.meals[0], id: `m-${from}`, consumed_at: `${from}T13:00:00Z` }],
        sessions: [],
        weights: [
          { ...synthetic.weights[0], id: `w-${from}`, measured_at: `${from}T12:00:00Z` },
          { ...synthetic.weights[0], id: 'w-duplicado', measured_at: `${from}T12:00:00Z` },
        ],
        statuses: [], estimates: [],
      },
      error: null,
    }
  },
}
const fetched = await fetchPersonalTracking(fakeClient, { now: Date.parse('2026-11-17T12:00:00Z') })
assert.equal(rpcCalls.length, 3, '84 días se leen en tres ventanas de 28')
assert.equal(fetched.ready, true)
assert.equal(fetched.data.weights.length, 4, 'las filas repetidas entre ventanas se descartan')
assert.equal(fetched.data.weights[0].measured_at.slice(0, 10), rpcCalls[0].p_start)
assert.equal(fetched.data.birthDate, '1995-01-01')

console.log('OK: adaptador personal lee comidas, pesajes y rutinas reales sin inventar datos')
