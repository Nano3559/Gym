// Adaptador de datos reales para el modelo predictivo.
//
// Convierte los registros del propio socio (meal_logs, weight_logs,
// routine_sessions y los snapshot de energía) a la MISMA forma que usa la demo,
// de modo que se puedan entrenar las mismas funciones de Ridge con prior.
//
// No inventa comidas ni pesos: si faltan datos, lo dice y la interfaz cae a la
// demostración. Las semanas se descubren a partir de los pesajes reales, no se
// asume que existan 84 días seguidos como en la demo.

import { localDay } from './progressData.js'
import { shiftDay } from './projectionData.js'
import { estimateEnergy } from './energyData.js'
import { fitTrackingModel } from './clientPredictiveModel.js'

const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const round = (value, digits = 2) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null
const dayOf = (timestamp, timezone) => {
  const ms = Date.parse(timestamp)
  return Number.isFinite(ms) ? localDay(ms, timezone) : null
}
const mergeById = (chunks, key = 'id') => {
  const seen = new Map()
  for (const chunk of chunks) {
    for (const row of chunk ?? []) if (row?.[key] != null && !seen.has(row[key])) seen.set(row[key], row)
  }
  return [...seen.values()].sort((a, b) => String(a[key]).localeCompare(String(b[key])))
}

/** Descarga el seguimiento real por ventanas de 28 días (el RPC admite 31). */
export async function fetchPersonalTracking(client, options = {}) {
  if (!client) return { ready: false, reason: 'Supabase no está configurado.' }
  const now = options.now ?? Date.now()
  const { data: sessionData } = await client.auth.getSession()
  const user = sessionData?.session?.user
  if (!user) return { ready: false, reason: 'Inicia sesión para usar tus comidas y rutinas.' }

  const { data: progressProfile } = await client
    .from('progress_profiles').select('*').eq('user_id', user.id).maybeSingle()
  const { data: publicProfile } = await client
    .from('profiles').select('nombre, fecha_nacimiento').eq('id', user.id).maybeSingle()

  if (!progressProfile) {
    return { ready: false, reason: 'Completa tu perfil de progreso (altura, sexo y zona horaria) para personalizar el cálculo.' }
  }
  const timezone = options.timezone || progressProfile.timezone || 'America/La_Paz'
  const birthDate = progressProfile.birth_date || publicProfile?.fecha_nacimiento || null
  if (!birthDate) return { ready: false, reason: 'Falta tu fecha de nacimiento en el perfil para estimar el gasto.' }

  const asOf = shiftDay(localDay(now, timezone), -1)
  const days = clamp(Math.floor(options.days ?? 84), 14, 168)
  const startDay = shiftDay(asOf, -(days - 1))

  const chunks = []
  const errors = []
  for (let from = startDay; from <= asOf; from = shiftDay(from, 28)) {
    const to = shiftDay(from, 27) > asOf ? asOf : shiftDay(from, 27)
    const { data, error } = await client.rpc('get_balance_data', { p_start: from, p_end: to, p_timezone: timezone })
    if (error) {
      errors.push(error.message)
      continue
    }
    chunks.push(data)
  }
  if (!chunks.length) {
    return { ready: false, reason: errors[0] || 'No se pudo leer tu seguimiento.' }
  }

  const profile = {
    ...progressProfile,
    user_id: user.id,
    nombre: publicProfile?.nombre || 'Tú',
  }
  // mergeById ordena por id; aquí el orden debe ser cronológico para que
  // currentWeight y la primera fecha observada sean los correctos.
  const chronological = (rows, field) => rows.slice().sort(
    (a, b) => String(a[field]).localeCompare(String(b[field])),
  )
  const data = {
    now,
    asOf,
    startDay,
    timezone,
    profile,
    birthDate,
    meals: chronological(mergeById(chunks.map((chunk) => chunk?.meals)), 'consumed_at'),
    sessions: chronological(mergeById(chunks.map((chunk) => chunk?.sessions)), 'occurred_at'),
    weights: chronological(mergeById(chunks.map((chunk) => chunk?.weights)), 'measured_at'),
    annotations: mergeById(chunks.map((chunk) => chunk?.annotations)),
    statuses: mergeById(chunks.map((chunk) => chunk?.statuses ?? []).map((rows) => (rows ?? []).map((row) => ({ ...row, id: `${row.local_date}|${row.timezone}` }))), 'id'),
    estimates: mergeById(chunks.map((chunk) => chunk?.estimates)),
    read_at: chunks.at(-1)?.read_at ?? null,
  }
  if (data.weights.length < 2) {
    return { ready: false, reason: 'Registra al menos dos pesajes para aprender de tu evolución real.' }
  }
  return { ready: true, data, errors }
}

function expenditureForDay({ day, timezone, profile, birthDate, weight, sessions, annotations, estimates }) {
  const last = estimates
    .filter((entry) => entry.local_date === day && entry.timezone === timezone)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
  if (last?.method_version === 'mifflin-met-replacement-v1' &&
      last?.snapshot?.version === 'mifflin-met-replacement-v1' &&
      Number.isFinite(Number(last.snapshot.total))) {
    return Number(last.snapshot.total)
  }
  if (!weight) return null
  const snapshot = estimateEnergy({
    day,
    timezone,
    profile,
    birthDate,
    weight,
    sessions,
    annotations,
    factor: 1.4,
    activityComplete: true,
  })
  return snapshot?.complete && Number.isFinite(Number(snapshot.total)) ? Number(snapshot.total) : null
}

/**
 * Pares (características, cambio observado) con semanas descubiertas en los
 * pesajes reales. Solo cuentan días con comidas confirmadas: no se rellenan
 * días inexistentes con calorías inventadas.
 */
export function weeklyObservationsFor(data) {
  const timezone = data.timezone
  const weights = (data.weights ?? []).slice().sort(
    (a, b) => String(a.measured_at).localeCompare(String(b.measured_at)),
  )
  if (weights.length < 2) return []

  const firstDay = dayOf(weights[0].measured_at, timezone)
  const lastDay = dayOf(weights.at(-1).measured_at, timezone)
  if (!firstDay || !lastDay) return []

  const mealsByDay = new Map()
  for (const meal of data.meals ?? []) {
    if (meal.confirmation !== 'confirmed' || meal.es_comida !== true) continue
    if (!Number.isFinite(Number(meal.calorias))) continue
    const day = dayOf(meal.consumed_at, timezone)
    if (!day) continue
    const entry = mealsByDay.get(day) ?? { kcal: 0, protein: 0 }
    entry.kcal += Number(meal.calorias) || 0
    entry.protein += Number(meal.proteinas_g) || 0
    mealsByDay.set(day, entry)
  }
  const sessionsByDay = new Map()
  for (const session of data.sessions ?? []) {
    if (session.session_status === 'void') continue
    const day = dayOf(session.occurred_at, timezone)
    if (!day) continue
    const list = sessionsByDay.get(day) ?? []
    list.push(session)
    sessionsByDay.set(day, list)
  }

  const weightOnOrBefore = (target) => {
    let found = null
    for (const weight of weights) {
      const day = dayOf(weight.measured_at, timezone)
      if (day && day <= target) found = weight
    }
    return found
  }

  const rows = []
  for (let from = firstDay; shiftDay(from, 7) <= lastDay; from = shiftDay(from, 7)) {
    const to = shiftDay(from, 6)
    // La etiqueta se mide entre dos pesajes: el de inicio de semana y el
    // siguiente, que cae justo al empezar la semana siguiente.
    const startWeight = weightOnOrBefore(from)
    const endWeight = weightOnOrBefore(shiftDay(from, 7))
    if (!startWeight || !endWeight || startWeight.id === endWeight.id) continue

    let intakeTotal = 0
    let proteinTotal = 0
    let expenditureTotal = 0
    let daysWithData = 0
    let strengthMinutes = 0
    let cardioMinutes = 0
    let tons = 0
    let strengthSessions = 0
    let cardioSessions = 0
    for (let offset = 0; offset < 7; offset++) {
      const day = shiftDay(from, offset)
      const meals = mealsByDay.get(day)
      const sessions = sessionsByDay.get(day) ?? []
      if (meals && meals.kcal > 0) {
        const expenditure = expenditureForDay({
          day,
          timezone,
          profile: data.profile,
          birthDate: data.birthDate,
          weight: weightOnOrBefore(day),
          sessions,
          annotations: (data.annotations ?? []).filter((entry) => sessions.some((session) => session.id === entry.session_id)),
          estimates: data.estimates ?? [],
        })
        if (Number.isFinite(expenditure)) {
          intakeTotal += meals.kcal
          proteinTotal += meals.protein
          expenditureTotal += expenditure
          daysWithData++
        }
      }
      for (const session of sessions) {
        const minutes = Number(session.duration_sec ?? 0) / 60
        if ((session.exercises ?? []).length > 0) {
          strengthMinutes += minutes
          strengthSessions++
          tons += (session.exercises ?? []).reduce(
            (sum, entry) => sum + Number(entry.loadKg ?? 0) * Number(entry.reps ?? 0), 0,
          ) / 1000
        } else {
          cardioMinutes += minutes
          cardioSessions++
        }
      }
    }
    if (!daysWithData) continue

    const intakeKcal = intakeTotal / daysWithData
    const deficitKcalDay = expenditureTotal / daysWithData - intakeKcal
    const weightKg = Number(endWeight.weight_kg)
    const observedKgWeek = Number(startWeight.weight_kg) - weightKg
    if (![intakeKcal, deficitKcalDay, weightKg, observedKgWeek].every(Number.isFinite)) continue

    rows.push({
      week: rows.length + 1,
      from,
      to,
      deficitKcalDay: round(deficitKcalDay, 1),
      strengthSessions,
      strengthMinutes: round(strengthMinutes, 1),
      cardioSessions,
      cardioMinutes: round(cardioMinutes, 1),
      strengthTons: round(tons, 3),
      intakeKcal: round(intakeKcal, 1),
      proteinG: round(proteinTotal / daysWithData, 1),
      proteinPerKg: round(proteinTotal / daysWithData / weightKg, 3),
      adherence: round(daysWithData / 7, 3),
      observedKgWeek: round(observedKgWeek, 4),
      features: {
        deficit100kcal: round(deficitKcalDay / 100, 4),
        strengthHours: round(strengthMinutes / 60, 4),
        strengthTons: round(tons, 6),
        proteinPerKg: round(proteinTotal / daysWithData / weightKg, 4),
        adherence: round(daysWithData / 7, 4),
      },
    })
  }
  return rows
}

/** Ajuste con división temporal adaptada a las semanas realmente disponibles. */
export function trainPersonalModel(data) {
  const rows = weeklyObservationsFor(data)
  if (rows.length < 3) {
    return {
      ready: false,
      rows,
      reason: `Solo hay ${rows.length} semana(s) completa(s) con pesajes y comidas; hacen falta al menos 3.`,
    }
  }
  const validationSize = rows.length >= 6 ? 1 : 0
  const testSize = rows.length >= 5 ? 2 : rows.length >= 4 ? 1 : 0
  const trainEnd = rows.length - validationSize - testSize
  const split = {
    train: rows.slice(0, trainEnd),
    validation: validationSize ? rows.slice(trainEnd, trainEnd + validationSize) : [],
    test: testSize ? rows.slice(rows.length - testSize) : [],
  }
  const fitted = fitTrackingModel(split.train, { validation: split.validation, test: split.test })
  const last = rows.at(-1)
  const tonsPerSession = last?.strengthTons && last.strengthSessions
    ? last.strengthTons / last.strengthSessions
    : 1.04
  return {
    ready: true,
    rows,
    split,
    ...fitted,
    currentWeight: Number((data.weights ?? []).at(-1)?.weight_kg),
    tonsPerSession,
    data,
  }
}

/** Plan inicial calculado con la media de las semanas observadas del socio. */
export function planFromPersonalData(data, fitted, fallbackPlan) {
  const plan = { ...fallbackPlan }
  const rows = fitted?.rows ?? []
  if (!rows.length) return plan
  const recent = rows.slice(-3)
  const average = (pick) => {
    const values = recent.map(pick).filter(Number.isFinite)
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
  }
  const withStrength = recent.filter((row) => row.strengthSessions > 0)
  const withCardio = recent.filter((row) => row.cardioSessions > 0)

  const intake = average((row) => row.intakeKcal)
  const protein = average((row) => row.proteinPerKg)
  const sessions = average((row) => row.strengthSessions)
  const minutes = withStrength.length
    ? withStrength.reduce((sum, row) => sum + row.strengthMinutes, 0) /
      withStrength.reduce((sum, row) => sum + row.strengthSessions, 0)
    : null
  const cardio = average((row) => row.cardioSessions)
  const cardioMinutes = withCardio.length
    ? withCardio.reduce((sum, row) => sum + row.cardioMinutes, 0) /
      withCardio.reduce((sum, row) => sum + row.cardioSessions, 0)
    : null

  if (Number.isFinite(intake)) plan.intakeKcal = clamp(Math.round(intake / 10) * 10, 800, 5000)
  if (Number.isFinite(protein)) plan.proteinPerKg = clamp(Math.round(protein * 10) / 10, 0.6, 2.5)
  if (Number.isFinite(sessions)) plan.strengthSessions = clamp(Math.round(sessions), 0, 7)
  if (Number.isFinite(minutes)) plan.minutesPerStrength = clamp(Math.round(minutes / 5) * 5, 10, 180)
  if (Number.isFinite(cardio)) plan.cardioSessions = clamp(Math.round(cardio), 0, 14)
  if (Number.isFinite(cardioMinutes)) plan.minutesPerCardio = clamp(Math.round(cardioMinutes / 5) * 5, 5, 180)
  return plan
}
