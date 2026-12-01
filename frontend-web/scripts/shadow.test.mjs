import assert from 'node:assert/strict'
import { shiftDay, makeProjection } from '../src/lib/projectionData.js'
import { daysFromBalance, shadowProfile, replayCalibration, makeShadowRecord, evaluateShadow, summarizeShadow, SHADOW_VERSION } from '../src/lib/shadowForecast.js'

const timezone = 'UTC', asOf = '2020-03-24', start = shiftDay(asOf, -83)
const weights = Array.from({ length: 84 }, (_, i) => ({ id: String(i), measured_at: `${shiftDay(start, i)}T07:00Z`, weight_kg: 85 - i * 0.04 }))
const rows = weights.map((w, i) => ({ day: w.measured_at.slice(0, 10), eligible: true, balance: -400, intake: 2100, expenditure: 2500, issues: i % 10 === 0 ? ['Alimentación incompleta.'] : [] }))
const profile = { formula_sex: 'female', height_cm: 165 }, birthDate = '1985-05-05'
const snapshot = makeProjection({ weights, balance: { rows }, asOf, timezone, now: Date.parse('2020-03-25T12:00Z') })

// Un día incompleto nunca cuenta como 0 kcal
const days = daysFromBalance({ rows, weights, timezone })
assert.equal(days.length, 84); assert.equal(days[0].mealsComplete, false); assert.equal(days[0].loggedKcal, null); assert.equal(days[1].loggedKcal, 2100)
assert.equal(shadowProfile({ profile: { formula_sex: 'x', height_cm: 165 }, birthDate, weightKg: 80, asOf }), null)
assert.equal(shadowProfile({ profile, birthDate, weightKg: 80, asOf }).age, 34)
assert.ok(replayCalibration({ days, asOf: 83, profile: shadowProfile({ profile, birthDate, weightKg: 82, asOf }) }).state.revisions > 0)

const made = makeShadowRecord({ snapshot, balanceRows: rows, weights, profile, birthDate, timezone })
assert.equal(made.ready, true); const rec = made.record
assert.equal(rec.version, SHADOW_VERSION); assert.equal(rec.incumbent.version, 'observed-weekly-v2'); assert.equal(rec.incumbent.targetDay, '2020-03-31')
assert.deepEqual(rec.candidate.horizons.map((h) => h.days), [7, 28, 84])
assert.ok(rec.candidate.horizons.every((h) => h.lo <= h.point && h.point <= h.hi))
assert.equal(makeShadowRecord({ snapshot, balanceRows: rows, weights, profile: null, birthDate, timezone }).ready, false)
assert.equal(makeShadowRecord({ snapshot, balanceRows: rows.slice(0, 10), weights, profile, birthDate, timezone }).ready, false)

// Evaluación al madurar: pesajes posteriores a la emisión
const created_at = '2020-03-25T12:00:00Z'
const row = { id: 'a', timezone, created_at, record: rec }
const later = Array.from({ length: 100 }, (_, i) => ({ id: `l${i}`, measured_at: `${shiftDay(asOf, i + 1)}T07:00Z`, weight_kg: 81.6 - i * 0.04 }))
let ev = evaluateShadow([row], later, timezone, shiftDay(asOf, 3))
assert.ok(ev.every((r) => r.status === 'Pendiente de pesajes posteriores'), 'Nada madura antes de tiempo')
ev = evaluateShadow([row], later, timezone, shiftDay(asOf, 120))
assert.equal(ev.filter((r) => r.status === 'Evaluada').length, 3)
const e7 = ev.find((r) => r.days === 7), s = summarizeShadow(ev)
assert.ok(Number.isFinite(e7.candidateError) && Number.isFinite(e7.incumbentError) && Number.isFinite(e7.constantError))
assert.equal(ev.find((r) => r.days === 28).incumbentError, null, 'v2 solo emite a 7 días')
assert.equal(s.count, 3); assert.equal(s.byHorizon[7].pairedCount, 1)
// pesajes anteriores a la emisión no cuentan como resultado
assert.ok(evaluateShadow([row], later.map((w) => ({ ...w, measured_at: `${shiftDay(asOf, -1)}T07:00Z` })), timezone, shiftDay(asOf, 120)).every((r) => r.status !== 'Evaluada'))
assert.equal(evaluateShadow([{ ...row, record: { ...rec, version: 'otro' } }], later, timezone, shiftDay(asOf, 120))[0].status, 'Versión anterior: no se mezcla')
assert.equal(evaluateShadow([{ ...row, created_at: 'x' }], later, timezone, shiftDay(asOf, 120))[0].status, 'Emisión sin fecha verificable')
console.log('OK: modo sombra: días incompletos sin 0 kcal, perfil, calibración, registro doble, evaluación al madurar sin fuga de futuro y versiones.')
