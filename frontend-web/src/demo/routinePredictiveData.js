// Datos de seguimiento con la MISMA forma que producen los servicios de la app.
// Son ficticios, pero están generados con las funciones reales: mealPayload,
// estimateEnergy y calculatePeriodBalance. El modelo se entrena con ellos igual
// que se entrenaría con los registros Supabase de un cliente.
//
// Novedad frente a la demo anterior: hay sesiones de fuerza tomadas de
// DEFAULT_ROUTINES, con series que incluyen `loadKg`, tal como las guarda
// RoutineContext en `routine_sessions.exercises`.

import { createDemoProgress } from './progressDemoData.js'
import { DEFAULT_ROUTINES } from '../data/defaultRoutines.js'
import { shiftDay } from '../lib/projectionData.js'
import { mealPayload, mealTotals } from '../lib/trackingData.js'
import { estimateEnergy, ageOnDay } from '../lib/energyData.js'
import { calculatePeriodBalance } from '../lib/balanceData.js'
import {
  fitTrackingModel,
  predictWeeklyRate,
  estimatePlanExpenditure,
  featuresFromPlan,
  partitionMonthlyRates,
  monthsToGoal,
  buildTrajectory,
} from '../lib/clientPredictiveModel.js'

const FULLBODY = DEFAULT_ROUTINES.find((routine) => routine.id === 'fullbody') ?? DEFAULT_ROUTINES[0]
const LOAD_KG = { squat: 40, pushup: 0, lunge: 16, plank: 0, deadlift: 50 }

// Once semanas con planes distintos: así el modelo aprende de variaciones reales
// de ingesta, sesiones de fuerza y cambio observado, en lugar de memorizar una
// única semana repetida.
const WEEK_PLANS = [
  { kcal: 1850, protein: 95, strength: [0, 2], loss: 0.32 },
  { kcal: 1800, protein: 100, strength: [0, 2, 4], loss: 0.4 },
  { kcal: 1740, protein: 105, strength: [0, 2, 4], loss: 0.47 },
  { kcal: 1820, protein: 95, strength: [1, 3], loss: 0.36 },
  { kcal: 1770, protein: 100, strength: [0, 2, 4], loss: 0.44 },
  { kcal: 1710, protein: 110, strength: [0, 2, 4, 6], loss: 0.5 },
  { kcal: 1800, protein: 100, strength: [0, 2, 4], loss: 0.41 },
  { kcal: 1830, protein: 95, strength: [1, 3], loss: 0.35 },
  { kcal: 1750, protein: 105, strength: [0, 2, 4], loss: 0.45 },
  { kcal: 1800, protein: 100, strength: [0, 2, 4], loss: 0.4 },
  { kcal: 1780, protein: 100, strength: [1, 3, 5], loss: 0.42 },
]
const planForDay = (index) => WEEK_PLANS[Math.min(Math.floor(index / 7), WEEK_PLANS.length - 1)]
const round = (value, digits = 2) => Number(value.toFixed(digits))

const isoAt = (day, time) => `${day}T${time}:00Z`
const dayOf = (timestamp) => String(timestamp).slice(0, 10)

function strengthExercises() {
  return FULLBODY.ejercicios.map((exercise) => ({
    exerciseId: exercise.exerciseId,
    set: 1,
    reps: exercise.targetReps ?? 0,
    durationSec: exercise.targetDuration ?? 0,
    loadKg: LOAD_KG[exercise.exerciseId] ?? 0,
  }))
}

function tonnageOf(sessions) {
  return sessions.reduce((sum, session) => sum + (session.exercises ?? []).reduce(
    (total, entry) => total + Number(entry.loadKg ?? 0) * Number(entry.reps ?? 0), 0,
  ), 0)
}

/** 84 días de seguimiento con rutina de fuerza, dieta y pesajes diarios. */
export function createRoutinePredictiveData(now = Date.now()) {
  const base = createDemoProgress(now)
  const startDay = shiftDay(base.asOf, -83)
  const weights = []
  const meals = []
  const strengthSessions = []
  const strengthAnnotations = []
  let currentWeight = 82

  for (let i = 0; i < 84; i++) {
    const day = shiftDay(startDay, i)
    const plan = planForDay(i)
    // Acumular sin redondear: una pérdida de 0,02 kg/semana es 0,003 kg/día
    // y redondearla cada día la convertiría en cero.
    currentWeight -= plan.loss / 7
    weights.push({
      id: `demo-weight-routine-${i}`,
      weight_kg: Number(currentWeight.toFixed(3)),
      measured_at: isoAt(day, '12:00'),
      created_at: isoAt(day, '12:00'),
    })

    const kcalA = Math.round(plan.kcal * 0.42)
    for (const [slot, hour, kcal, protein, carbs, fat] of [
      [0, '13', kcalA, Math.round(plan.protein * 0.45), 75, 15],
      [1, '22', plan.kcal - kcalA, plan.protein - Math.round(plan.protein * 0.45), 95, 25],
    ]) {
      meals.push({
        id: `demo-meal-${i}-${slot}`,
        consumed_at: isoAt(day, hour),
        source: 'manual',
        ...mealPayload({
          alimento: slot ? 'Cena ficticia' : 'Almuerzo ficticio',
          portion: 'Una porción de ejemplo',
          portions: 1,
          calorias: kcal,
          proteinas_g: protein,
          carbohidratos_g: carbs,
          grasas_g: fat,
        }),
      })
    }

    if (plan.strength.includes(i % 7)) {
      const session = {
        id: `demo-strength-${i}`,
        routine_title: FULLBODY.nombre,
        session_status: 'completed',
        intensity: 'moderate',
        occurred_at: isoAt(day, '08:00'),
        started_at: isoAt(day, '08:00'),
        completed_at: isoAt(day, '08:45'),
        duration_sec: 2700,
        active_sec: 2400,
        rest_sec: 300,
        paused_sec: 0,
        preparation_sec: 0,
        exercises: strengthExercises(),
      }
      strengthSessions.push(session)
      strengthAnnotations.push({ session_id: session.id, activity_code: '02054' })
    }
  }

  const sessions = [...base.sessions, ...strengthSessions].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
  const annotations = [...base.annotations, ...strengthAnnotations]
  const data = {
    ...base,
    startDay,
    weights,
    meals,
    sessions,
    annotations,
    estimates: [],
  }

  // Recalcular la energía con las sesiones nuevas: la app nunca confía en un
  // snapshot guardado, recalcula desde los registros vigentes.
  for (let i = 0; i < 84; i++) {
    const day = shiftDay(startDay, i)
    const sessionsForDay = sessions.filter((session) => dayOf(session.occurred_at) === day)
    const snapshot = estimateEnergy({
      day,
      timezone: data.timezone,
      profile: data.profile,
      birthDate: data.birthDate,
      weight: weights[i],
      sessions: sessionsForDay,
      annotations: annotations.filter((annotation) => sessionsForDay.some((session) => session.id === annotation.session_id)),
      factor: 1.4,
      activityComplete: true,
      now: data.now,
    })
    data.estimates.push({
      id: `demo-estimate-routine-${i}`,
      local_date: day,
      timezone: data.timezone,
      method_version: snapshot.version,
      snapshot,
      created_at: new Date(data.now).toISOString(),
    })
  }
  return data
}

/** Pares (características, cambio observado) para el entrenamiento supervisado. */
export function weeklyObservations(data) {
  const rows = []
  for (let week = 0; week < 11; week++) {
    const from = shiftDay(data.startDay, week * 7)
    const to = shiftDay(data.startDay, week * 7 + 6)
    const balance = calculatePeriodBalance(data, from, to, data.timezone, data.now)
    if (!balance.covered) continue
    const deficitKcalDay = -balance.accumulated / balance.covered
    const mealsOfWeek = data.meals.filter((meal) => {
      const day = dayOf(meal.consumed_at)
      return day >= from && day <= to
    })
    const intake = mealTotals(mealsOfWeek)
    const weightKg = data.weights[week * 7 + 7].weight_kg
    const sessionsOfWeek = data.sessions.filter((session) => {
      const day = dayOf(session.occurred_at)
      return day >= from && day <= to && session.session_status !== 'void'
    })
    const isStrength = (session) => (session.exercises?.length ?? 0) > 0
    const strengthSessions = sessionsOfWeek.filter(isStrength)
    const strengthMinutes = strengthSessions.reduce((sum, session) => sum + session.duration_sec / 60, 0)
    const cardioMinutes = sessionsOfWeek.filter((session) => !isStrength(session))
      .reduce((sum, session) => sum + session.duration_sec / 60, 0)
    // La diferencia ya cubre los 7 días completos, así que es el cambio semanal.
    const observedKgWeek = data.weights[week * 7].weight_kg - weightKg

    rows.push({
      week: week + 1,
      from,
      to,
      deficitKcalDay: round(deficitKcalDay, 1),
      strengthSessions: strengthSessions.length,
      strengthMinutes: round(strengthMinutes, 1),
      cardioMinutes: round(cardioMinutes, 1),
      strengthTons: round(tonnageOf(strengthSessions) / 1000, 3),
      intakeKcal: round(intake.calorias / 7, 1),
      proteinG: round(intake.proteinas_g / 7, 1),
      proteinPerKg: round(intake.proteinas_g / 7 / weightKg, 3),
      adherence: round(balance.covered / 7, 3),
      observedKgWeek: round(observedKgWeek, 4),
      features: {
        deficit100kcal: round(deficitKcalDay / 100, 4),
        strengthHours: round(strengthMinutes / 60, 4),
        strengthTons: round(tonnageOf(strengthSessions) / 1000, 6),
        proteinPerKg: round(intake.proteinas_g / 7 / weightKg, 4),
        adherence: round(balance.covered / 7, 4),
      },
    })
  }
  return rows
}

/** División temporal: no se mezclan semanas futuras en el entrenamiento. */
export function splitWeeks(rows) {
  return {
    train: rows.slice(0, 7),
    validation: rows.slice(7, 9),
    test: rows.slice(9),
  }
}

export const DEFAULT_PLAN = Object.freeze({
  goalId: 'weightLossRate',
  amountKg: 6,
  intakeKcal: 1800,
  strengthSessions: 4,
  minutesPerStrength: 45,
  cardioSessions: 3,
  minutesPerCardio: 20,
  proteinPerKg: 1.2,
})

export const GOALS = Object.freeze([
  { id: 'weightLossRate', label: 'Bajar de peso', key: 'weight' },
  { id: 'fatLossRate', label: 'Perder masa grasa', key: 'fat' },
  { id: 'leanGainRate', label: 'Ganar masa magra', key: 'lean' },
])

export function trainFromData(data) {
  const rows = weeklyObservations(data)
  const split = splitWeeks(rows)
  const fitted = fitTrackingModel(split.train, { validation: split.validation, test: split.test })
  const currentWeight = data.weights.at(-1).weight_kg
  const tonsPerSession = rows.at(-1)?.strengthTons
    ? rows.at(-1).strengthTons / (rows.at(-1).strengthSessions || 1)
    : 1.04
  return { rows, split, ...fitted, currentWeight, tonsPerSession, data }
}

/** Predicción de un plan (alimentación + rutina) usando el modelo ya ajustado. */
export function predictPlan(data, fitted, plan = DEFAULT_PLAN) {
  const expenditure = estimatePlanExpenditure({
    weightKg: fitted.currentWeight,
    heightCm: data.profile.height_cm,
    age: ageOnDay(data.birthDate, data.asOf),
    sex: data.profile.formula_sex,
    factor: 1.4,
    strengthMinutes: Number(plan.strengthSessions) * Number(plan.minutesPerStrength),
    cardioMinutes: Number(plan.cardioSessions) * Number(plan.minutesPerCardio),
  })
  if (!expenditure) return { error: 'Faltan datos del perfil para estimar el gasto.' }
  const features = featuresFromPlan({
    expenditureKcal: expenditure.total,
    intakeKcal: plan.intakeKcal,
    strengthMinutes: Number(plan.strengthSessions) * Number(plan.minutesPerStrength),
    strengthTons: Number(plan.strengthSessions) * fitted.tonsPerSession * 1000,
    proteinPerKg: plan.proteinPerKg,
    adherence: 1,
  })
  const weeklyKgWeek = predictWeeklyRate(fitted.model, features)
  if (weeklyKgWeek === null) return { error: 'El plan tiene datos incompletos.' }
  const partition = partitionMonthlyRates(weeklyKgWeek, {
    proteinPerKg: plan.proteinPerKg,
    strengthSessions: Number(plan.strengthSessions),
  })
  const goal = GOALS.find((item) => item.id === plan.goalId) ?? GOALS[0]
  const rate = partition[goal.key]
  const timing = monthsToGoal(rate, plan.amountKg)
  return {
    expenditure,
    features,
    deficitKcalDay: round(expenditure.total - Number(plan.intakeKcal), 1),
    weeklyKgWeek: round(weeklyKgWeek, 4),
    partition,
    goal,
    rate,
    timing,
    trajectory: buildTrajectory(rate, timing.months),
  }
}

/** Tres escenarios para ver cuánto aporta cada palanca. */
export function compareScenarios(data, fitted, plan = DEFAULT_PLAN) {
  const observedIntake = Math.round(fitted.rows.reduce((sum, row) => sum + row.intakeKcal, 0) / fitted.rows.length)
  return [
    { id: 'full', label: 'Tu plan completo', plan },
    { id: 'noStrength', label: 'Sin sesiones de fuerza', plan: { ...plan, strengthSessions: 0 } },
    { id: 'sameDiet', label: 'Misma ingesta observada', plan: { ...plan, intakeKcal: observedIntake } },
  ].map((scenario) => ({ ...scenario, result: predictPlan(data, fitted, scenario.plan) }))
}
