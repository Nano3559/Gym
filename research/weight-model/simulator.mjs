// Simulador de usuarios virtuales con gasto real conocido.
//
// Cada usuario tiene una verdad oculta (composición, gasto, ingesta, agua) y un
// proceso de observación (pesajes, registros, estimación de gasto de la app).
// Lo que ve un método de proyección es solo lo observable; lo demás se conserva
// para medir errores.

import { makeRng, hashSeed, clamp, sigmoid, logit } from './prng.mjs'
import { v, SCENARIOS, CALIBRATION_SCENARIOS } from './params.mjs'
import { hallConstants, hallStep, mifflinRest24 } from './physiology.mjs'
import { MET_ACTIVITIES } from '../../frontend-web/src/lib/energyData.js'

export const START_DATE = '2026-01-05' // lunes: el día 0 es lunes
export const DEFAULT_DAYS = 196

export const dayLabel = (startDate, t) => new Date(Date.parse(`${startDate}T12:00Z`) + t * 86400000).toISOString().slice(0, 10)
const FACTORS = [1.4, 1.6, 1.8]
const CATEGORIES = ['02054', '02022', '02024', '17190', '01010', '01200']
const CATEGORY_WEIGHTS = [0.4, 0.15, 0.1, 0.2, 0.1, 0.05]

// Estimación de gasto de la aplicación (mifflin-met-replacement-v1): misma
// aritmética que estimateEnergy() en energyData.js; la prueba la compara con la real.
export function appEnergyTotal({ kg, height, age, male, factor, sessions }) {
  const rest24 = mifflinRest24(kg, height, age, male)
  const base = rest24 * factor
  let extra = 0
  for (const s of sessions) {
    const gross = MET_ACTIVITIES[s.code].met * 3.5 * kg / 200 * s.minutes
    extra += Math.max(0, gross - (base / 1440) * s.minutes)
  }
  return Math.round(base) + Math.round(extra)
}

// Cadena de Markov de dos estados con probabilidad estacionaria p y
// autocorrelación de primer orden ρ.
const markov = (rng, previous, p, rho) => rng.bernoulli(previous ? p + rho * (1 - p) : p * (1 - rho))

export function simulateUser({ seed, scenario, index, days = DEFAULT_DAYS, startDate = START_DATE }) {
  const sc = SCENARIOS[scenario] ?? CALIBRATION_SCENARIOS[scenario]
  if (!sc) throw new Error(`Escenario desconocido: ${scenario}`)
  const ws = sc.waterScale ?? 1 // sensibilidad: multiplica los componentes de agua
  const rng = makeRng(hashSeed(seed, scenario, index))
  const k = hallConstants()

  // ---- Persona ----
  const male = rng.bernoulli(0.5)
  const age = 19 + rng.int(41)
  const height = Math.round((male ? clamp(rng.normal(175, 7), 155, 200) : clamp(rng.normal(162, 6.5), 145, 185)) * 10) / 10
  const [bmiMean, bmiSd, bmiMin, bmiMax] = v('bmiMean')
  const bmi = clamp(rng.normal(bmiMean, bmiSd), bmiMin, bmiMax)
  const BW0 = bmi * (height / 100) ** 2
  const [b1, b2, b3, b4] = v('bodyFatBmiFormula')
  const bodyFat = clamp(b1 * bmi + b2 * age + b3 * (male ? 1 : 0) + b4 + rng.normal(0, 3.5), 8, 55) / 100
  const F0 = Math.max(3, BW0 * bodyFat), L0 = BW0 - F0

  // ---- Gasto verdadero ----
  const rmr0 = mifflinRest24(BW0, height, age, male) * clamp(1 + rng.normal(0, v('rmrSigma')), 0.7, 1.3)
  const pal = clamp(rng.normal(v('palMean'), v('palSd')), 1.3, 1.95)
  let nearest = FACTORS.reduce((best, f, i) => (Math.abs(f - pal) < Math.abs(FACTORS[best] - pal) ? i : best), 0)
  if (rng.bernoulli(v('factorMisreport'))) nearest = clamp(nearest + (rng.bernoulli(0.5) ? 1 : -1), 0, 2)
  const reportedFactor = FACTORS[nearest]

  // ---- Ejercicio ----
  const perWeek = rng.weighted([0, 1, 2, 3, 4, 5], [0.15, 0.10, 0.20, 0.25, 0.15, 0.15])
  const trainDows = new Set()
  while (trainDows.size < perWeek) trainDows.add(rng.int(7))
  const category = rng.weighted(CATEGORIES, CATEGORY_WEIGHTS)
  const metUser = rng.lognormalMean1(v('metSigmaUser'))
  const metListed = MET_ACTIVITIES[category].met
  const netExercise = (met, kg, minutes, rate) => Math.max(0, met * 3.5 * kg / 200 * minutes - rate * minutes)
  const rate0 = rmr0 * pal / 1440
  const EXbar = (perWeek * 0.85 / 7) * netExercise(metListed * metUser, BW0, 50, rate0)
  const EEb = rmr0 * pal + EXbar
  const user = { EEb, EIb: EEb, F0, L0, BW0, delta: (0.9 * rmr0 * pal - rmr0) / BW0 }

  // ---- Dieta ----
  const goal = rng.weighted(['lose', 'maintain', 'gain'], [v('goalMix').lose, v('goalMix').maintain, v('goalMix').gain])
  const plan = goal === 'lose' ? -rng.uniform(...v('deficitLose'))
    : goal === 'gain' ? rng.uniform(...v('surplusGain')) : rng.normal(0, 0.02)
  const compliance0 = rng.uniform(0.5, 1.0)
  const tauCompliance = rng.uniform(...v('complianceDecay'))
  const weekend = 1 + rng.normal(v('weekendBoost'), 0.05)
  const weekMean = (5 + 2 * weekend) / 7
  const binge = { mean: 1 + v('bingeProb') * (1.6 - 1) }

  // ---- Participación ----
  const archetype = rng.weighted(Object.keys(sc.mix), Object.values(sc.mix))
  const range = v('archetypes')[archetype]
  const pLog = rng.uniform(...range.pLog)
  const pWeigh = rng.uniform(...range.pWeigh)
  const pActivity = clamp(v('activityComplete')[0] + v('activityComplete')[1] * pLog, 0, 1)
  const underMean = Math.min(v('underReportCap'), (v('underReportBase') + v('underReportPerBmi') * Math.max(0, bmi - 22)) * (sc.underScale ?? 1))
  const underUser = sc.exactLogging ? (rng.normal(0, 1), 0) : clamp(rng.normal(underMean, v('underReportSdUser')), -0.1, 0.6)
  let dropDay = Infinity
  for (let t = 0; t < days; t++) if (rng.bernoulli(v('dropoutHazard') * range.dropout)) { dropDay = t; break }

  // ---- Estado diario ----
  let state = { F: F0, L: L0, AT: 0 }
  let compDev = 0, neat = 0, waterAr = 0, spike = 0, ema = EEb, prevEI = EEb
  let lapseLeft = 0, prevWeigh = false, prevLog = false, prevAct = false
  let lastWeight = null
  const waterSdTotal = 0.01
  const out = {
    day: [], dow: [], trueWeight: [], scaleWeight: [], observed: [], EI: [], EE: [], F: [],
    loggedIntake: [], appTotal: [], eligible: [], balance: [], mealsComplete: [],
  }

  for (let t = 0; t < days; t++) {
    const dow = t % 7
    const BW = state.F + state.L

    // Ingesta real
    compDev = 0.9 * compDev + Math.sqrt(1 - 0.81) * 0.06 * rng.normal()
    const compliance = clamp(compliance0 * Math.exp(-t / tauCompliance) + compDev, 0, 1.2)
    // Fin de semana y días de exceso se normalizan para que no sumen ingesta media extra.
    let EI = EEb * (1 + plan * compliance) * (dow >= 5 ? weekend : 1) / weekMean * rng.lognormalMean1(v('dayIntakeSd'))
    if (rng.bernoulli(v('bingeProb'))) EI *= rng.uniform(1.4, 1.8) / binge.mean
    else EI /= binge.mean
    EI = Math.max(600, EI)
    const high = EI > 1.25 * ema

    // Ejercicio real
    let exercise = 0
    const sessions = []
    if (trainDows.has(dow) && !rng.bernoulli(0.15)) {
      const minutes = Math.round(clamp(rng.normal(50, 12), 20, 100))
      const rmrNow = rmr0 + k.gammaF * (state.F - F0) + k.gammaL * (state.L - L0)
      exercise = netExercise(metListed * metUser * rng.lognormalMean1(v('metSigmaSession')), BW, minutes, rmrNow * pal / 1440)
      sessions.push({ minutes, code: category })
    }

    // Gasto y tejidos
    neat = v('neatAr') * neat + Math.sqrt(1 - v('neatAr') ** 2) * v('neatSd') * rng.normal()
    state = hallStep(state, { EI, exerciseDelta: exercise - EXbar, neat }, user, k)
    const BWnow = state.F + state.L

    // Agua y báscula
    waterAr = v('waterArPhi') * waterAr + Math.sqrt(1 - v('waterArPhi') ** 2) * v('waterArSd') * ws * BWnow * rng.normal()
    const weekly = v('waterWeeklyAmp') * ws * BWnow * Math.cos(2 * Math.PI * dow / 7)
    const coupling = v('waterIntakeCoupling') * ws * (prevEI / ema - 1) * (BWnow / 80)
    spike *= 0.55
    if (rng.bernoulli(v('spikeProb'))) spike += rng.uniform(...v('spikeKg')) * ws * BWnow / 80
    const water = waterAr + weekly + coupling + spike
    const scale = BWnow + water

    // Participación
    if (lapseLeft === 0 && rng.bernoulli(v('lapseProb') * range.lapse)) lapseLeft = 5 + rng.int(17)
    const lapse = lapseLeft > 0
    if (lapse) lapseLeft--
    const dropped = t >= dropDay
    let weighed = false
    if (!dropped) {
      const waterZ = clamp(water / (waterSdTotal * BWnow), 0, 3)
      let p = sigmoid(logit(pWeigh) - v('avoidWeighing') * waterZ)
      if (lapse) p *= 0.3
      weighed = markov(rng, prevWeigh, p, v('streakiness'))
    }
    prevWeigh = weighed
    let meals = false
    if (!dropped && !lapse) {
      meals = markov(rng, prevLog, pLog * (high && !sc.exactLogging ? v('skipHighLog') : 1), v('streakiness'))
    }
    prevLog = meals
    const activityState = markov(rng, prevAct, pActivity, v('streakiness'))
    prevAct = activityState
    const activityComplete = meals && activityState

    let observed = null
    if (weighed) {
      observed = Math.round((scale + rng.normal(0, v('scaleSd'))) * 10) / 10
      lastWeight = { t, kg: observed }
    }

    // Registro y estimación de la app (misma aritmética que energyData.js)
    let loggedIntake = null, appTotal = null, balance = null, eligible = false
    if (meals) {
      loggedIntake = Math.round(EI * (1 - underUser) * rng.lognormalMean1(v('portionNoiseSd')) * (high && !sc.exactLogging ? 1 - v('highDayOmission') : 1))
    }
    if (lastWeight && t - lastWeight.t <= 30) {
      appTotal = appEnergyTotal({ kg: lastWeight.kg, height, age, male, factor: reportedFactor, sessions: activityComplete ? sessions : [] })
    }
    if (meals && activityComplete && appTotal != null) { eligible = true; balance = Math.round(loggedIntake - appTotal) }

    out.day.push(dayLabel(startDate, t)); out.dow.push(dow)
    out.trueWeight.push(BWnow); out.scaleWeight.push(scale); out.observed.push(observed)
    out.EI.push(EI); out.EE.push(state.EE); out.F.push(state.F)
    out.loggedIntake.push(loggedIntake); out.appTotal.push(appTotal)
    out.eligible.push(eligible); out.balance.push(balance); out.mealsComplete.push(meals)

    ema += 0.25 * (EI - ema); prevEI = EI
  }

  return {
    id: `${scenario}-${index}`, index, scenario, archetype, goal, male, age, height, bmi, BW0, F0, pal, reportedFactor, rmr0, EEb,
    pWeigh, pLog, underUser, dropDay, perWeek, delta: user.delta, ...out,
  }
}
