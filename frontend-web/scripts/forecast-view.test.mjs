import assert from 'node:assert/strict'
import { shiftDay } from '../src/lib/projectionData.js'
import { daysFromBalance, replayCalibration, shadowProfile, SHADOW_CONFIG } from '../src/lib/shadowForecast.js'
import { buildForecast } from '../src/lib/forecast.js'
import { chartModel, chartDescription, confidenceView, fmtChange, fmtDay, fmtKg, goalText, horizonRows, notReadyMessages, pickScenario } from '../src/lib/forecastView.js'

// Previsión real construida con el mismo canal que forecastService (datos sintéticos, 84 días).
const timezone = 'UTC', asOfDay = '2020-03-24', start = shiftDay(asOfDay, -83)
const weights = Array.from({ length: 84 }, (_, i) => ({ id: String(i), measured_at: `${shiftDay(start, i)}T07:00Z`, weight_kg: 85 - i * 0.04 }))
const rows = weights.map((w, i) => ({ day: w.measured_at.slice(0, 10), eligible: true, balance: -400, intake: 2100, expenditure: 2500, issues: i % 10 === 0 ? ['Alimentación incompleta.'] : [] }))
const days = daysFromBalance({ rows, weights, timezone }), asOfT = days.find((d) => d.day === asOfDay).t
const profile = shadowProfile({ profile: { formula_sex: 'female', height_cm: 165 }, birthDate: '1985-05-05', weightKg: 81.7, asOf: asOfDay })
const replay = replayCalibration({ days, asOf: asOfT, profile })
const forecast = buildForecast({ days, asOf: asOfT, state: replay.state, profile, formulaKcal: replay.formulaKcal, calibration: SHADOW_CONFIG.config })
assert.equal(forecast.ready, true)

// Formatos: nunca NaN ni «undefined»
assert.equal(fmtKg(81.75), '81,8 kg'); assert.equal(fmtKg(NaN), 'No disponible'); assert.equal(fmtKg(null), 'No disponible')
assert.equal(fmtChange(-1.234), '−1,2 kg'); assert.equal(fmtChange(0.8), '+0,8 kg'); assert.equal(fmtChange(0.01), 'Sin cambio'); assert.equal(fmtChange(undefined), 'No disponible')
assert.equal(fmtDay('2020-04-07'), '7 de abril de 2020'); assert.equal(fmtDay('2020-02-31'), 'fecha no disponible'); assert.equal(fmtDay(''), 'fecha no disponible')

// Escenarios: el base existe; un id desconocido cae al base; sin balance se usa la previsión simple
assert.equal(pickScenario(forecast).id, 'actual'); assert.equal(pickScenario(forecast, 'no-existe').id, 'actual')
assert.deepEqual(forecast.scenarios.map((s) => s.id).sort(), ['actual', 'mas-10', 'menos-10'])
const end = (id) => pickScenario(forecast, id).horizons.at(-1).point
assert.ok(end('menos-10') < end('actual') && end('actual') < end('mas-10'), 'Comer menos lleva a menos peso que mantener, y comer más a más')
const noBalance = pickScenario({ ...forecast, scenarios: [] }, 'menos-10')
assert.equal(noBalance.id, 'actual'); assert.equal(noBalance.horizons.length, 3)
assert.equal(pickScenario(null).horizons.length, 0)

// Tabla: tres plazos con fechas desde el corte, intervalo ordenado y referencia = ancla
const table = horizonRows({ forecast, scenario: pickScenario(forecast), asOfDay })
assert.deepEqual(table.map((r) => r.targetDay), [shiftDay(asOfDay, 7), shiftDay(asOfDay, 28), shiftDay(asOfDay, 84)])
assert.deepEqual(table.map((r) => r.label), ['1 semana', '4 semanas', '12 semanas'])
assert.ok(table.every((r) => r.lo <= r.point && r.point <= r.hi && r.constant === forecast.anchorKg))
assert.ok(table[0].hi - table[0].lo > 0.1, 'El intervalo tiene anchura real')
assert.equal(horizonRows({ forecast, scenario: { horizons: [{ weeks: 1, days: 7, point: NaN, lo: 1, hi: 2 }] }, asOfDay }).length, 0, 'Se descartan horizontes inválidos')

// Gráfico: geometría finita, dentro del lienzo, banda ordenada y referencia dentro del eje
for (const id of ['actual', 'menos-10', 'mas-10']) {
  const sc = pickScenario(forecast, id), m = chartModel({ anchorKg: forecast.anchorKg, horizons: sc.horizons })
  for (const text of [m.band, m.center]) { assert.ok(!/NaN|Infinity|undefined/.test(text)); assert.ok(text.startsWith('M')) }
  for (const p of m.points) {
    assert.ok([p.x, p.yPoint, p.yLo, p.yHi].every(Number.isFinite))
    assert.ok(p.x >= 0 && p.x <= m.width && [p.yPoint, p.yLo, p.yHi].every((y) => y >= 0 && y <= m.height), 'Todo cae dentro del lienzo')
    assert.ok(p.yHi <= p.yPoint && p.yPoint <= p.yLo, 'El límite alto queda por encima en pantalla')
  }
  assert.ok(m.constantY >= 0 && m.constantY <= m.height)
  assert.deepEqual(m.xTicks.map((t) => t.label), ['Hoy', '1 semana', '4 semanas', '12 semanas'])
  const shown = m.xTicks.filter((t) => t.show)
  assert.deepEqual(shown.map((t) => t.label), ['Hoy', '4 semanas', '12 semanas'], 'La etiqueta de 1 semana se omite para no pisar «Hoy»')
  assert.ok(shown.every((t, i) => i === 0 || t.x - shown[i - 1].x >= 64), 'Ninguna etiqueta mostrada queda a menos de 64 px de otra')
  assert.equal(m.yTicks.length, 3); assert.ok(m.yTicks.every((t) => !t.label.includes('No disponible')))
}
assert.equal(chartModel({ anchorKg: NaN, horizons: forecast.horizons }), null); assert.equal(chartModel({ anchorKg: 80, horizons: [] }), null)
assert.equal(chartModel({ anchorKg: 80, horizons: [{ days: 7, point: 80, lo: NaN, hi: 81 }] }), null)
const flat = chartModel({ anchorKg: 80, horizons: [{ days: 7, point: 80, lo: 80, hi: 80 }] })
assert.ok(flat && Number.isFinite(flat.max - flat.min) && flat.max > flat.min, 'Un intervalo de anchura cero no divide entre cero')
const desc = chartDescription({ rows: table, anchorKg: forecast.anchorKg, level: forecast.level })
assert.ok(desc.includes('80 %') && desc.includes('12 semanas') && !desc.includes('NaN'))

// Fecha de meta
assert.match(goalText({ status: 'estimada', targetKg: 79, earliestDays: 30, centralDays: 45, latestDays: 60 }, asOfDay).text, /Llegarías a 79,0 kg entre el .* y el .*No es una fecha garantizada/)
assert.match(goalText({ status: 'estimada', targetKg: 79, earliestDays: 30, centralDays: 45, latestDays: null }, asOfDay).text, /supera las 12 semanas/)
assert.equal(goalText({ status: 'fuera-de-horizonte', message: 'Fuera.' }, asOfDay).text, 'Fuera.'); assert.equal(goalText(null, asOfDay), null)

// Confianza y mensajes
assert.equal(confidenceView(forecast.confidence).level, 'alta'); assert.equal(confidenceView({ level: 'otra' }).label, 'Confianza baja'); assert.equal(confidenceView(undefined).reasons.length, 0)
assert.equal(notReadyMessages({ messages: ['Falta algo.'] })[0], 'Falta algo.'); assert.ok(notReadyMessages(undefined)[0].length > 10)
console.log('OK: vista de previsión: formatos, escenarios coherentes, tabla con fechas, gráfico finito y dentro del lienzo, meta y confianza.')
