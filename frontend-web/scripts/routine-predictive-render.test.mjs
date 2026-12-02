import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' })
try {
  const { default: Demo } = await server.ssrLoadModule('/src/demo/RoutinePredictiveDemo.jsx')
  const html = renderToStaticMarkup(React.createElement(Demo))
  for (const text of [
    '¿En cuántos meses llegarías a tu objetivo?',
    'Cuéntanos tu plan',
    'Ingesta diaria (kcal)',
    'Sesiones de fuerza por semana',
    'Proteína (g por kg de peso)',
    'Tu estimación',
    'Ver evolución mes a mes',
    'Ajustar minutos y cardio (opcional)',
    'Ver detalle técnico (para el docente)',
    'Semanas observadas',
    'Coeficientes aprendidos vs. prior fisiológico',
    'app-tracking-ridge-v1',
  ]) assert.ok(html.includes(text), text)
  assert.ok((html.match(/<table/g) ?? []).length >= 4)
  assert.ok(html.includes('<svg'))
  assert.ok(!html.includes('NaN'))
  assert.ok(!html.includes('Infinity'))
  assert.ok(!html.includes('undefined'))

  // El modo personal se prueba con un prop inyectado: los efectos no corren en
  // SSR, pero sí el render del banner y del conmutador de datos.
  const { createRoutinePredictiveData, trainFromData, DEFAULT_PLAN } =
    await server.ssrLoadModule('/src/demo/routinePredictiveData.js')
  const personalData = createRoutinePredictiveData(Date.UTC(2026, 10, 17, 12))
  const personal = {
    data: personalData,
    fitted: trainFromData(personalData),
    plan: { ...DEFAULT_PLAN },
    weeks: 11,
  }
  const personalHtml = renderToStaticMarkup(React.createElement(Demo, { personal }))
  for (const text of [
    'tu seguimiento real',
    '11 semanas observadas',
    'Ver con datos de ejemplo',
    'Peso actual registrado',
    'registros propios',
  ]) assert.ok(personalHtml.includes(text), `falta en modo personal: ${text}`)
  assert.ok(!personalHtml.includes('Estimación orientativa con datos ficticios'))
  assert.ok(!personalHtml.includes('NaN'))
  assert.ok(!personalHtml.includes('undefined'))

  const { default: Hero } = await server.ssrLoadModule('/src/components/Hero.jsx')
  const heroHtml = renderToStaticMarkup(React.createElement(Hero, {
    onInscribirme() {}, onVerPlanes() {}, onOpenVision() {}, onOpenTrainer() {}, isAuthenticated: false,
  }))
  assert.ok(heroHtml.includes('Calcular mi meta'))
  assert.ok(heroHtml.includes('href="/?demo=predictivo"'))
  console.log('OK: demo simple con detalle técnico plegado y botón en la portada')
} finally {
  await server.close()
}
