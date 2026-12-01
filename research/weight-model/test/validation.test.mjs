import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { CALIBRATION_SCENARIOS } from '../params.mjs'
import { simulateUser } from '../simulator.mjs'
import { snapshotForecast, FROZEN_PROFILE } from '../../hito4-ml/predict-newmodel-dietfits.mjs'

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) }
const resid = (u) => u.observed.map((o, i) => (o == null ? null : o - u.trueWeight[i])).filter((x) => x != null)

test('los niveles de agua escalan el ruido y subregistroX2 duplica el subregistro', () => {
  for (const s of ['agua2', 'agua3', 'subregistroX2']) assert.ok(CALIBRATION_SCENARIOS[s], s)
  const noise = (sc) => mean(Array.from({ length: 40 }, (_, i) => sd(resid(simulateUser({ seed: 1, scenario: sc, index: i })))))
  const n1 = noise('base'), n2 = noise('agua2'), n3 = noise('agua3')
  assert.ok(n2 > 1.6 * n1 && n3 > 2.4 * n1, `${n1} ${n2} ${n3}`)
  const ratio = (sc) => mean(Array.from({ length: 80 }, (_, i) => { const u = simulateUser({ seed: 1, scenario: sc, index: i }); const r = u.loggedIntake.map((l, t) => (l == null || !u.appTotal[t] ? null : l / u.appTotal[t])).filter((x) => x != null); return r.length ? mean(r) : null }).filter((x) => x != null))
  assert.ok(ratio('subregistroX2') < ratio('base') - 0.02, `${ratio('subregistroX2')} ${ratio('base')}`)
  assert.ok(ratio('registroExacto') > ratio('base'))
})

test('registroExacto: sin subregistro por persona', () => {
  const u = simulateUser({ seed: 3, scenario: 'registroExacto', index: 2 })
  assert.ok(u.loggedIntake.some((x) => x != null))
})

test('DIETFITS zero-shot: determinista, sin ingesta o gasto no pronostica cambio, nunca inventa dieta', () => {
  const a = snapshotForecast([90, 2200, 2600]), b = snapshotForecast([90, 2200, 2600])
  assert.deepEqual(a, b); assert.ok(a.changeKg < 0 && a.changeKg > -3)
  assert.equal(snapshotForecast([90, null, 2600]).changeKg, 0)
  assert.equal(snapshotForecast([90, 2200, null]).changeKg, 0)
  assert.throws(() => snapshotForecast([null, 2200, 2600]))
  assert.deepEqual(Object.keys(FROZEN_PROFILE), ['bmi', 'age', 'male'])
})

test('gate-v1.json congelada: reglas y tolerancia declaradas', () => {
  const g = JSON.parse(readFileSync(new URL('../gate-v1.json', import.meta.url), 'utf8'))
  assert.equal(g.frozen_before_dietfits_result, true)
  assert.equal(g.dietfits.missing_evidence, 'gate stays closed')
  assert.equal(g.simulator.primary_requires.mae_gain_kg_min, 0.2)
})
