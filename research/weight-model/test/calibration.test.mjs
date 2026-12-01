import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PARAMS, v } from '../params.mjs'
import { simulateUser } from '../simulator.mjs'
import {
  HALL_UNVERIFIED, CALIBRATION_CONFIG, energyDensity, fitTrend, observeExpenditure, initCalibration, reviseCalibration, predictWeight, expenditureNow,
} from '../../../frontend-web/src/lib/energyCalibration.js'

const profile = { bmi: 27, age: 35, male: true }
const RHO = energyDensity(0.22 * 80)

// Serie sintética sin ruido: ingesta registrada constante y peso que cambia al ritmo que implica un gasto real.
function series({ trueEE = 2500, intake = 2100, formula = 2800, n = 120, kg0 = 80, logEvery = 1, weighEvery = 1, noise = () => 0 }) {
  const rate = (intake - trueEE) / RHO
  return Array.from({ length: n }, (_, t) => ({
    t, weightKg: t % weighEvery === 0 ? kg0 + rate * t + noise(t) : null,
    mealsComplete: t % logEvery === 0, loggedKcal: t % logEvery === 0 ? intake : null,
    formulaKcal: formula, formulaComplete: true,
  }))
}
const weekly = (days, cfg = CALIBRATION_CONFIG, p = profile) => {
  let state = initCalibration({ formulaKcal: days[0].formulaKcal, profile: p, config: cfg }), last = null
  for (let t = 14; t < days.length; t++) {
    const obs = observeExpenditure({ days: days.slice(0, t + 1), asOf: t, profile: p, firstT: 0, config: cfg })
    last = reviseCalibration(state, obs, t, cfg); state = last.state
  }
  return { state, last }
}

test('constantes de Hall del módulo coinciden con las del registro del simulador (sin verificar)', () => {
  assert.equal(HALL_UNVERIFIED.verified, false)
  assert.ok(Math.abs(HALL_UNVERIFIED.rhoFKcal - v('rhoF') * 1000 / 4.184) < 1e-9)
  assert.ok(Math.abs(HALL_UNVERIFIED.rhoLKcal - v('rhoL') * 1000 / 4.184) < 1e-9)
  assert.equal(HALL_UNVERIFIED.forbesC0, v('forbesC'))
  assert.deepEqual(Object.values(HALL_UNVERIFIED.bodyFat), v('bodyFatBmiFormula'))
  assert.equal(PARAMS.rhoF.verified, false)
})

test('densidad energética: sale de la partición de Forbes, no es 7700 fija', () => {
  const d = [10, 20, 30, 45].map((F) => energyDensity(F))
  assert.ok(d.every((x, i) => i === 0 || x > d[i - 1]), 'crece con la masa grasa')
  assert.ok(d.every((x) => x > 5500 && x < 9441))
  assert.ok(!d.some((x) => Math.abs(x - 7700) < 1e-6))
})

test('un día sin registro completo nunca cuenta como 0 kcal', () => {
  const full = series({ n: 40 })
  const holes = full.map((d) => (d.t % 3 === 0 ? { ...d, mealsComplete: false, loggedKcal: 0 } : d)) // marcado incompleto aunque traiga 0
  const nulls = full.map((d) => (d.t % 3 === 0 ? { ...d, mealsComplete: false, loggedKcal: null } : d))
  const a = observeExpenditure({ days: holes, asOf: 39, profile, firstT: 0 })
  const b = observeExpenditure({ days: nulls, asOf: 39, profile, firstT: 0 })
  assert.equal(a.ok, true)
  assert.equal(a.parts.intakeMean, 2100, 'la media usa solo días completos')
  assert.equal(a.parts.intakeDays, b.parts.intakeDays)
  assert.equal(a.parts.intakeDays, full.filter((d) => d.t >= 12 && d.t % 3 !== 0).length)
  // un día completo con 0 kcal sí es un dato (ayuno real) y baja la media
  const fast = full.map((d) => (d.t === 30 ? { ...d, loggedKcal: 0 } : d))
  assert.ok(observeExpenditure({ days: fast, asOf: 39, profile, firstT: 0 }).parts.intakeMean < 2100)
})

test('sin datos suficientes no hay observación y el estado solo gana incertidumbre', () => {
  const few = series({ n: 30, weighEvery: 9 })
  assert.equal(observeExpenditure({ days: few, asOf: 29, profile, firstT: 0 }).ok, false)
  const sparse = series({ n: 30, logEvery: 8 })
  assert.equal(observeExpenditure({ days: sparse, asOf: 29, profile, firstT: 0 }).ok, false)
  let s = initCalibration({ formulaKcal: 2800 })
  const r = reviseCalibration(s, { ok: false, reason: 'x' }, 14)
  assert.equal(r.state.offset, 0)
  const r2 = reviseCalibration(r.state, { ok: false, reason: 'x' }, 35)
  assert.ok(r2.state.variance > s.variance)
})

test('límite de cambio por revisión: 25 kcal/día y una sola revisión por semana', () => {
  const days = series({ trueEE: 2100, intake: 2100, formula: 3200 }) // fórmula 1100 kcal por encima
  const cfg = { ...CALIBRATION_CONFIG }
  let state = initCalibration({ formulaKcal: 3200 })
  const offsets = []
  for (let t = 14; t < 120; t++) {
    const before = state.offset
    const r = reviseCalibration(state, observeExpenditure({ days: days.slice(0, t + 1), asOf: t, profile, firstT: 0 }), t, cfg)
    state = r.state
    if (r.applied !== 0) offsets.push(Math.abs(state.offset - before))
  }
  assert.ok(offsets.length >= 10 && offsets.length <= 16, `revisiones aplicadas: ${offsets.length}`)
  assert.ok(offsets.every((x) => x <= 25 + 1e-9), 'nunca más de 25 por revisión')
  assert.ok(Math.abs(state.offset) <= 0.35 * 3200 + 1e-9)
  // llamar de nuevo el mismo día o al siguiente no aplica otro paso
  const again = reviseCalibration(state, observeExpenditure({ days, asOf: 119, profile, firstT: 0 }), 120)
  assert.equal(again.applied, 0)
})

test('tope absoluto opcional (el ±200 anterior) se respeta', () => {
  const days = series({ trueEE: 2100, intake: 2100, formula: 3200 })
  const cfg = { ...CALIBRATION_CONFIG, maxOffsetKcal: 200, stepKcal: 1e9 }
  const { state } = weekly(days, cfg)
  assert.ok(Math.abs(state.offset) <= 200 + 1e-9)
})

test('contracción: más ruido en los datos → paso menor hacia la observación', () => {
  const state = initCalibration({ formulaKcal: 2800 })
  const cfg = { ...CALIBRATION_CONFIG, stepKcal: 1e9 }
  const obs = (variance) => ({ ok: true, offset: -400, formula: 2800, variance })
  const precise = reviseCalibration(state, obs(100 ** 2), 14, cfg).applied
  const noisy = reviseCalibration(state, obs(600 ** 2), 14, cfg).applied
  assert.ok(Math.abs(precise) > Math.abs(noisy) && Math.abs(noisy) > 0)
  assert.ok(Math.abs(precise) < 400, 'nunca salta del todo a la observación')
})

test('converge al gasto real con datos sin ruido (sin límite de paso y con el límite de 25)', () => {
  const days = series({ trueEE: 2500, intake: 2100, formula: 2800, n: 220 })
  const free = weekly(days, { ...CALIBRATION_CONFIG, stepKcal: 1e9 }).state
  assert.ok(Math.abs(free.offset - -300) < 60, `sin límite: ${free.offset.toFixed(0)}`)
  assert.ok(Math.sqrt(free.variance) < Math.sqrt(initCalibration({ formulaKcal: 2800 }).variance) / 2)
  const capped = weekly(days).state
  assert.ok(Math.abs(capped.offset - -300) < 70, `con límite: ${capped.offset.toFixed(0)}`)
})

test('arranque en frío: intervalo ancho el día 1 que se estrecha al calibrar', () => {
  const days = series({ trueEE: 2500, intake: 2100, formula: 2800, n: 200, noise: (t) => 0.4 * Math.sin(t * 2.1) })
  const state0 = initCalibration({ formulaKcal: 2800 })
  const day1 = predictWeight({ days: days.slice(0, 3), asOf: 2, horizon: 28, state: state0, profile, formulaKcal: 2800 })
  const { state } = weekly(days)
  const late = predictWeight({ days: days.slice(0, 190), asOf: 189, horizon: 28, state, profile, formulaKcal: 2800 })
  assert.equal(day1.ready, true); assert.equal(late.ready, true)
  assert.ok(day1.sd > 2 * late.sd, `sd día 1 ${day1.sd.toFixed(2)} vs ${late.sd.toFixed(2)}`)
  assert.equal(day1.basis, 'fórmula'); assert.equal(late.basis, 'calibrado')
  assert.ok(day1.sd * 1.645 > 1, 'a 28 días el día 1 no debe parecer preciso')
})

test('sin ingesta registrada se predice sin balance y con la incertidumbre de ritmo desconocido', () => {
  const days = series({ n: 10 }).map((d) => ({ ...d, mealsComplete: false, loggedKcal: null }))
  const p = predictWeight({ days, asOf: 9, horizon: 28, state: initCalibration({ formulaKcal: 2800 }), profile, formulaKcal: 2800 })
  assert.equal(p.basis, 'sin-ingesta'); assert.equal(p.rate, 0)
  assert.ok(p.sd > CALIBRATION_CONFIG.noInfoRateSd * 20)
  assert.equal(predictWeight({ days: [], asOf: 5, horizon: 7, state: initCalibration({ formulaKcal: 2800 }), profile, formulaKcal: 2800 }).ready, false)
})

test('la tendencia con picos de agua se recorta y la varianza crece con la autocorrelación', () => {
  const pts = Array.from({ length: 28 }, (_, t) => ({ t, kg: 80 - 0.03 * t + (t === 10 ? 3 : 0) }))
  assert.ok(Math.abs(fitTrend(pts).slope - -0.03) < 0.005)
  const white = Array.from({ length: 28 }, (_, t) => ({ t, kg: 80 + 0.5 * Math.sin(t * 7.3) }))
  const smooth = Array.from({ length: 28 }, (_, t) => ({ t, kg: 80 + 0.5 * Math.sin(t * 0.3) }))
  assert.ok(fitTrend(smooth).inflation > fitTrend(white).inflation)
})

test('expenditureNow suma el desfase a la fórmula', () => {
  const s = { ...initCalibration({ formulaKcal: 2800 }), offset: -120 }
  assert.equal(expenditureNow(s, 2900).kcal, 2780)
})

test('simulador: registro exacto no subregistra y la línea base no cambia', () => {
  const rel = []
  for (let i = 0; i < 60; i++) {
    const u = simulateUser({ seed: 3, scenario: 'registroExacto', index: i })
    assert.equal(u.underUser, 0)
    u.day.forEach((_, t) => { if (u.mealsComplete[t]) rel.push((u.loggedIntake[t] - u.EI[t]) / u.EI[t]) })
  }
  assert.ok(Math.abs(rel.reduce((s, x) => s + x, 0) / rel.length) < 0.015)
  const a = simulateUser({ seed: 3, scenario: 'base', index: 4 }), b = simulateUser({ seed: 3, scenario: 'base', index: 4 })
  assert.deepEqual(a.loggedIntake, b.loggedIntake)
  assert.ok(Array.from({ length: 20 }, (_, i) => simulateUser({ seed: 3, scenario: 'base', index: i }).underUser).filter((x) => x > 0.03).length > 10)
})
