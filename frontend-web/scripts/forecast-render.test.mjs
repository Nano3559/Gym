import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'vite'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { shiftDay } from '../src/lib/projectionData.js'
import { daysFromBalance, replayCalibration, shadowProfile, SHADOW_CONFIG } from '../src/lib/shadowForecast.js'
import { buildForecast } from '../src/lib/forecast.js'

const timezone = 'UTC', asOfDay = '2020-03-24', start = shiftDay(asOfDay, -83)
const weights = Array.from({ length: 84 }, (_, i) => ({ id: String(i), measured_at: `${shiftDay(start, i)}T07:00Z`, weight_kg: 85 - i * 0.04 }))
const rows = weights.map((w, i) => ({ day: w.measured_at.slice(0, 10), eligible: true, balance: -400, intake: 2100, expenditure: 2500, issues: i % 10 === 0 ? ['Alimentación incompleta.'] : [] }))
const days = daysFromBalance({ rows, weights, timezone }), asOfT = days.find((d) => d.day === asOfDay).t
const profile = shadowProfile({ profile: { formula_sex: 'female', height_cm: 165 }, birthDate: '1985-05-05', weightKg: 81.7, asOf: asOfDay })
const replay = replayCalibration({ days, asOf: asOfT, profile })
const make = (goal) => buildForecast({ days, asOf: asOfT, state: replay.state, profile, formulaKcal: replay.formulaKcal, goal, calibration: SHADOW_CONFIG.config })

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' })
try {
  const { ForecastDetails, default: ForecastPanel } = await server.ssrLoadModule('/src/components/ForecastPanel.jsx')
  const el = (data, scenarioId) => renderToString(React.createElement(ForecastDetails, { data, scenarioId })).replaceAll('<!-- -->', '') // React separa nodos de texto con comentarios
  const clean = (html) => { for (const bad of ['NaN', 'Infinity', 'undefined', 'null']) assert.ok(!html.includes(bad), `No debe aparecer ${bad}`) }

  // Con datos: cada escenario muestra tabla, gráfico, confianza y avisos de honestidad
  for (const id of ['actual', 'menos-10', 'mas-10']) {
    const html = el({ forecast: make({ targetKg: 79.5 }), asOfDay }, id)
    clean(html)
    for (const text of ['Confianza alta', 'Peso de referencia al 24 de marzo de 2020', 'Si en las próximas semanas', '1 semana', '4 semanas', '12 semanas', 'Rango del 80 %', 'Línea punteada', 'No es consejo médico', 'datos simulados', 'no se han comprobado', 'Detalle técnico del método', 'energy-calibration-v1']) assert.ok(html.includes(text), `Falta «${text}»`)
    assert.equal((html.match(/type="radio"/g) || []).length, 3, 'Tres escenarios de ingesta')
    assert.equal((html.match(/checked=""/g) || []).length, 1, 'Solo un escenario marcado')
    assert.ok(/role="img"[^>]*aria-label="Peso de referencia hoy/.test(html), 'El gráfico tiene descripción textual')
    assert.ok(html.includes('<caption') && html.includes('scope="col"') && html.includes('scope="row"'), 'La tabla es accesible')
    assert.ok(html.includes('<fieldset') && html.includes('<legend'), 'Los escenarios van agrupados')
    assert.ok(!/<form/i.test(html), 'Sin etiquetas form')
    assert.ok(!html.includes('simulador (simulador'), 'Sin texto repetido')
  }
  const sel = (id) => el({ forecast: make(null), asOfDay }, id).match(/<input[^>]*checked=""[^>]*value="([^"]+)"/)?.[1]
  assert.equal(sel('mas-10'), 'mas-10'); assert.equal(sel('inexistente'), 'actual')

  // Meta: con una alcanzable muestra fechas; sin meta no inventa nada
  const withGoal = make({ targetKg: 80.5 })
  if (withGoal.goal?.status === 'estimada') assert.ok(el({ forecast: withGoal, asOfDay }).includes('Llegarías a'))
  assert.ok(!el({ forecast: make(null), asOfDay }).includes('Llegarías a'))

  // Sin balance: no hay escenarios de ingesta, pero sí previsión y aviso
  const noScen = { ...make(null), scenarios: [], warnings: ['Sin ingesta registrada reciente no se pueden calcular escenarios de ingesta; el intervalo refleja solo la tendencia.'] }
  const htmlNoScen = el({ forecast: noScen, asOfDay }); clean(htmlNoScen)
  assert.ok(!htmlNoScen.includes('<fieldset') && htmlNoScen.includes('12 semanas') && htmlNoScen.includes('Sin ingesta registrada'))

  // Sin datos suficientes: explica qué falta y remite a la proyección de 7 días
  const none = el({ forecast: { ready: false, messages: ['La previsión solo está disponible entre 19 y 59 años.'] }, asOfDay })
  clean(none); assert.ok(none.includes('Todavía no hay una previsión') && none.includes('entre 19 y 59') && none.includes('proyección de 7 días') && !none.includes('<table'))
  assert.ok(el({ forecast: undefined, asOfDay }).includes('Aún no hay datos suficientes'))

  // Contenedor: etiquetado experimental, no reemplaza al método vigente, aviso de la copia de sombra
  const shell = renderToString(React.createElement(ForecastPanel, { timezone: 'UTC', refreshToken: 0 })).replaceAll('<!-- -->', '')
  assert.ok(shell.includes('Estimación a 12 semanas (experimental)') && shell.includes('no la reemplaza') && shell.includes('Calculando la previsión') && shell.includes('aria-labelledby="forecast-title"'))

  // Integración: la pantalla de proyección carga con el panel nuevo y conserva el método vigente
  await server.ssrLoadModule('/src/components/ProjectionPanel.jsx')
  const panelSource = await readFile(new URL('../src/components/ProjectionPanel.jsx', import.meta.url), 'utf8')
  assert.ok(panelSource.includes("import ForecastPanel from './ForecastPanel.jsx'") && panelSource.includes('<ForecastPanel timezone={timezone} refreshToken={refreshToken}/>'))
  assert.ok(panelSource.includes('Proyección experimental a 7 días') && panelSource.includes('Emitir y guardar esta proyección'), 'La proyección de 7 días sigue intacta')
  assert.ok(!panelSource.includes('save_progress_projection') && !/method_version\s*=\s*'energy/.test(panelSource), 'No se emite un método nuevo')
  console.log('OK: render de la previsión: escenarios, tabla y gráfico accesibles, avisos de honestidad, estados vacíos e integración sin tocar el método vigente.')
} finally { await server.close() }
