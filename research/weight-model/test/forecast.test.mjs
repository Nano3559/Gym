import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  CALIBRATION_CONFIG, energyDensity, initCalibration, observeExpenditure, reviseCalibration, prepareForecast,
} from '../../../frontend-web/src/lib/energyCalibration.js'
import {
  DISCLAIMER, FORECAST_CONFIG, buildForecast, capChange, checkEligibility, confidenceLevel, goalDateRange, quantileFor, calorieFloor,
} from '../../../frontend-web/src/lib/forecast.js'
import { FORECAST_CALIBRATION } from '../../../frontend-web/src/lib/forecastCalibration.js'

const male = { bmi: 27, age: 35, male: true }
const female = { bmi: 27, age: 35, male: false }
const RHO = energyDensity(0.22 * 80)
function series({ trueEE = 2500, intake = 2100, formula = 2500, n = 120, kg0 = 80, logShare = 1, weighEvery = 1, noise = (t) => 0.3 * Math.sin(t * 2.1) }) {
  const rate = (intake - trueEE) / RHO
  return Array.from({ length: n }, (_, t) => {
    const logged = logShare >= 1 || (t * 7919) % 100 < logShare * 100
    return { t, weightKg: t % weighEvery === 0 ? kg0 + rate * t + noise(t) : null, mealsComplete: logged, loggedKcal: logged ? intake : null, formulaKcal: formula, formulaComplete: true }
  })
}
const calibrate = (days, upTo, profile = male) => {
  let state = initCalibration({ formulaKcal: days[0].formulaKcal, profile })
  for (let t = 14; t <= upTo; t++) state = reviseCalibration(state, observeExpenditure({ days: days.slice(0, t + 1), asOf: t, profile, firstT: 0 }), t).state
  return state
}
const run = (days, asOf, profile = male, extra = {}) => {
  const upto = days.slice(0, asOf + 1)
  return buildForecast({ days: upto, asOf, state: calibrate(days, asOf, profile), profile, formulaKcal: 2500, ...extra })
}

test('rango de edad 19–59 y datos del perfil', () => {
  for (const age of [19, 35, 59]) assert.equal(checkEligibility({ ...male, age }).eligible, true, String(age))
  for (const age of [18, 60, 17, 75, 30.5, null]) assert.equal(checkEligibility({ ...male, age }).eligible, false, String(age))
  assert.equal(checkEligibility({ bmi: 27, age: 30 }).eligible, false, 'sin sexo')
  assert.equal(checkEligibility({ ...male, bmi: 12 }).eligible, false)
  const days = series({})
  const out = buildForecast({ days, asOf: 100, state: calibrate(days, 100), profile: { ...male, age: 60 }, formulaKcal: 2500 })
  assert.equal(out.ready, false); assert.equal(out.eligible, false)
  assert.ok(out.messages[0].includes('19') && out.messages[0].includes('59'))
  assert.equal(out.disclaimer, DISCLAIMER)
})

test('el mensaje de que no es consejo médico acompaña siempre', () => {
  assert.match(DISCLAIMER, /no es consejo médico/i)
  const days = series({})
  assert.equal(run(days, 100).disclaimer, DISCLAIMER)
  assert.equal(buildForecast({ days: [], asOf: 5, state: null, profile: male, formulaKcal: 2500 }).disclaimer, DISCLAIMER)
})

test('horizontes de 1, 4 y 12 semanas con intervalos que se ensanchan', () => {
  const f = run(series({}), 100)
  assert.equal(f.ready, true)
  assert.deepEqual(f.horizons.map((h) => [h.weeks, h.days]), [[1, 7], [4, 28], [12, 84]])
  assert.ok(f.horizons[0].hi - f.horizons[0].lo < f.horizons[1].hi - f.horizons[1].lo)
  assert.ok(f.horizons[1].hi - f.horizons[1].lo < f.horizons[2].hi - f.horizons[2].lo)
  assert.ok(f.horizons.every((h) => h.lo < h.point && h.point < h.hi))
  assert.equal(f.level, 0.8)
})

test('tope de ritmo semanal', () => {
  assert.equal(capChange(70, 80, 28, 0.8), 80 - 3.2)
  assert.equal(capChange(90, 80, 7, 0.8), 80.8)
  assert.equal(capChange(80.3, 80, 7, 0.8), 80.3)
  // ingesta muy baja y gasto alto: el balance sugiere una pérdida enorme
  const days = series({ trueEE: 2500, intake: 2500, formula: 2500 }).map((d) => ({ ...d, loggedKcal: d.mealsComplete ? 1500 : null }))
  const f = run(days, 60, male, { config: { ...FORECAST_CONFIG, ratePriorSd: 0, fuseSlope: false } })
  const cap = FORECAST_CONFIG.maxWeeklyFraction * f.anchorKg
  assert.ok(f.horizons.every((h) => Math.abs(h.changeKg) <= cap * h.days / 7 + 1e-6))
  assert.ok(f.horizons.some((h) => h.capped))
  assert.ok(f.warnings.some((w) => w.includes('tope')))
})

test('piso calórico en los escenarios', () => {
  assert.equal(calorieFloor(true), 1500); assert.equal(calorieFloor(false), 1200)
  const base = series({ intake: 1620, trueEE: 1900, formula: 1900 })
  const f = run(base, 100)
  const less = f.scenarios.find((s) => s.id === 'menos-10')
  assert.ok(less.intakeKcal >= 1500 - 1e-9 && less.floorApplied, `1620×0,9=1458 < 1500: se sube al piso (${less.intakeKcal})`)
  const low = run(series({ intake: 1100, trueEE: 1900, formula: 1900 }), 100)
  assert.ok(low.warnings.some((w) => w.includes('por debajo del mínimo')))
  assert.ok(!low.scenarios.some((s) => s.id.startsWith('menos')), 'no se ofrece comer menos por debajo del piso')
  const women = run(series({ intake: 1300, trueEE: 1900, formula: 1900 }), 100, female)
  assert.ok(women.scenarios.find((s) => s.id === 'menos-10').intakeKcal >= 1200)
  assert.ok(!women.warnings.some((w) => w.includes('por debajo del mínimo')), '1300 está sobre el piso de mujeres')
})

test('escenarios de ingesta: más ingesta, más peso; el actual coincide con el central', () => {
  const f = run(series({}), 100)
  const by = Object.fromEntries(f.scenarios.map((s) => [s.id, s]))
  for (const i of [0, 1, 2]) {
    assert.ok(by['menos-10'].horizons[i].point <= by.actual.horizons[i].point + 1e-9)
    assert.ok(by.actual.horizons[i].point <= by['mas-10'].horizons[i].point + 1e-9)
  }
  assert.ok(by['menos-10'].horizons[1].point < by['mas-10'].horizons[1].point, 'a 4 semanas se distinguen')
  for (let i = 0; i < 3; i++) assert.equal(by.actual.horizons[i].point, f.horizons[i].point)
})

test('confianza: alta, media y baja', () => {
  const full = series({ n: 100 })
  const st = calibrate(full, 99)
  assert.equal(confidenceLevel({ days: full, asOf: 99, state: st }).level, 'alta')
  const half = series({ n: 100, logShare: 0.5, weighEvery: 3 })
  assert.equal(confidenceLevel({ days: half, asOf: 99, state: st }).level, 'media')
  const few = series({ n: 100, logShare: 0.2, weighEvery: 9 })
  const low = confidenceLevel({ days: few, asOf: 99, state: st })
  assert.equal(low.level, 'baja'); assert.ok(low.reasons.length)
  assert.equal(confidenceLevel({ days: series({ n: 5 }), asOf: 4, state: initCalibration({ formulaKcal: 2500 }) }).level, 'baja', 'día 5')
  assert.equal(confidenceLevel({ days: full, asOf: 99, state: initCalibration({ formulaKcal: 2500 }) }).level, 'media', 'sin revisiones de calibración no es alta')
})

test('arranque en frío: el día 3 sale con intervalo más ancho que con meses de datos', () => {
  const days = series({ n: 150 })
  const early = run(days, 2)
  const late = run(days, 140)
  assert.equal(early.ready, true)
  assert.equal(early.confidence.level, 'baja')
  const w = (f, i) => f.horizons[i].hi - f.horizons[i].lo
  for (const i of [0, 1, 2]) assert.ok(w(early, i) > w(late, i), `horizonte ${i}`)
})

test('cuantiles: interpolación lineal y respaldo al conjunto', () => {
  const t = { q: { todos: { 7: { 0.8: 1 }, 28: { 0.8: 2 }, 84: { 0.8: 4 } }, alta: { 7: { 0.8: 3 }, 28: { 0.8: 3 }, 84: { 0.8: 3 } } } }
  assert.equal(quantileFor(7, 0.8, t), 1); assert.equal(quantileFor(3, 0.8, t), 1); assert.equal(quantileFor(100, 0.8, t), 4)
  assert.equal(quantileFor(17.5, 0.8, t), 1.5); assert.equal(quantileFor(56, 0.8, t), 3)
  assert.equal(quantileFor(28, 0.8, t, 'alta'), 3); assert.equal(quantileFor(28, 0.8, t, 'baja'), 2)
})

test('fecha de meta con rango', () => {
  const days = series({ trueEE: 2600, intake: 2000, formula: 2600, n: 100 })
  const upto = days.slice(0, 100)
  const state = calibrate(days, 99)
  const prep = prepareForecast({ days: upto, asOf: 99, state, profile: male, formulaKcal: 2600, config: { ...CALIBRATION_CONFIG, energyFeedback: 18, fuseSlope: true, ratePriorSd: 0.03 } })
  const maxKg = FORECAST_CONFIG.maxWeeklyFraction * prep.anchor
  const g = goalDateRange({ prep, goal: { targetKg: prep.anchor - 2 }, maxKgPerWeek: maxKg })
  assert.equal(g.status, 'estimada')
  assert.ok(g.earliestDays <= g.centralDays && g.centralDays <= (g.latestDays ?? Infinity))
  assert.ok(g.earliestDays >= 1)
  const far = goalDateRange({ prep, goal: { targetKg: prep.anchor - 12 }, maxKgPerWeek: maxKg })
  assert.ok(far.rateLimitDays >= Math.ceil(12 / (maxKg / 7)), 'el tope de ritmo fija un mínimo de días')
  if (far.earliestDays != null) assert.ok(far.earliestDays >= far.rateLimitDays)
  assert.equal(goalDateRange({ prep, goal: { targetKg: prep.anchor + 0.1 }, maxKgPerWeek: maxKg }).status, 'ya-alcanzada')
  assert.equal(goalDateRange({ prep, goal: { targetKg: 5 }, maxKgPerWeek: maxKg }).status, 'invalida')
})

const results = JSON.parse(readFileSync(fileURLToPath(new URL('../results/forecast-v1.json', import.meta.url)), 'utf8'))

test('la calibración incluida coincide con los residuos guardados', () => {
  assert.equal(FORECAST_CALIBRATION.calibrated, true)
  const v = results.variants[results.default]
  for (const tier of ['todos', 'alta', 'media', 'baja']) for (const h of [7, 28, 84]) for (const lv of [0.8, 0.9]) {
    assert.ok(Math.abs(FORECAST_CALIBRATION.q[tier][h][lv] - v.q[tier][h][lv]) < 5e-5, `${tier} ${h} ${lv}`)
  }
})

test('hecho cuando: la cobertura nominal del 80 % queda cerca de 80 % en el simulador', () => {
  const v = results.variants[results.default].scenarios.base.horizons
  for (const h of ['7', '28', '84']) {
    const c = v[h].overall.coverage80
    assert.ok(Math.abs(c - 0.8) <= 0.03, `horizonte ${h}: ${c}`)
    for (const tier of ['alta', 'media', 'baja']) assert.ok(Math.abs(v[h].byTier[tier].coverage80 - 0.8) <= 0.04, `${h} ${tier}: ${v[h].byTier[tier].coverage80}`)
  }
})
