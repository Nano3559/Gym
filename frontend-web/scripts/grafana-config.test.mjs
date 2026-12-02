import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import {
  dashboardUrl,
  findDashboard,
  grafanaSettings,
  GRAFANA_DASHBOARDS,
  isHttpUrl,
} from '../src/lib/grafanaConfig.js'

test('isHttpUrl solo acepta orígenes http(s) con host', () => {
  assert.equal(isHttpUrl('http://localhost:3000'), true)
  assert.equal(isHttpUrl('https://grafana.ejemplo.com/'), true)
  assert.equal(isHttpUrl('javascript:alert(1)'), false)
  assert.equal(isHttpUrl('ftp://ejemplo.com'), false)
  assert.equal(isHttpUrl(''), false)
  assert.equal(isHttpUrl(null), false)
})

test('grafanaSettings normaliza la URL y aplica valores por defecto', () => {
  const config = grafanaSettings({ VITE_GRAFANA_BASE_URL: 'http://localhost:3000/' })
  assert.equal(config.baseUrl, 'http://localhost:3000')
  assert.equal(config.dashboardUid, 'ironforge-admin')
  assert.equal(config.orgId, '1')
  assert.equal(config.configured, true)
})

test('grafanaSettings sin URL queda desconfigurado', () => {
  const config = grafanaSettings({})
  assert.equal(config.configured, false)
  assert.equal(dashboardUrl(config), null)
})

test('dashboardUrl construye el enlace embebible con el rango elegido', () => {
  const config = grafanaSettings({ VITE_GRAFANA_BASE_URL: 'http://localhost:3000' })
  const url = new URL(dashboardUrl(config, '30d'))
  assert.equal(url.pathname, '/d/ironforge-admin/ironforge-admin')
  assert.equal(url.searchParams.get('orgId'), '1')
  assert.equal(url.searchParams.get('from'), 'now-30d')
  assert.equal(url.searchParams.get('to'), 'now')
  assert.equal(url.searchParams.get('refresh'), '5m')
})

test('dashboardUrl usa 7d ante un rango desconocido y codifica el UID', () => {
  const config = grafanaSettings({
    VITE_GRAFANA_BASE_URL: 'https://grafana.ejemplo.com',
    VITE_GRAFANA_DASHBOARD_UID: 'panel admin',
    VITE_GRAFANA_ORG_ID: '2',
  })
  const url = new URL(dashboardUrl(config, 'no-existe'))
  assert.equal(url.pathname, '/d/panel%20admin/ironforge-admin')
  assert.equal(url.searchParams.get('from'), 'now-7d')
  assert.equal(url.searchParams.get('orgId'), '2')
})

test('cada dato relevante tiene su propio dashboard con uid único', () => {
  assert.equal(GRAFANA_DASHBOARDS.length, 8)
  const keys = GRAFANA_DASHBOARDS.map((dashboard) => dashboard.key)
  const uids = GRAFANA_DASHBOARDS.map((dashboard) => dashboard.uid)
  assert.equal(new Set(keys).size, keys.length)
  assert.equal(new Set(uids).size, uids.length)
  for (const key of ['resumen', 'ingresos', 'ventas', 'asistencias', 'membresias', 'planes', 'caja', 'stock']) {
    assert.ok(keys.includes(key), `falta el dashboard ${key}`)
  }
  assert.equal(findDashboard('ingresos').uid, 'ironforge-ingresos')
  assert.equal(findDashboard('no-existe'), null)
})

test('dashboardUrl respeta el dashboard elegido', () => {
  const config = grafanaSettings({ VITE_GRAFANA_BASE_URL: 'http://localhost:3000' })
  const url = new URL(dashboardUrl(config, '7d', 'asistencias'))
  assert.equal(url.pathname, '/d/ironforge-asistencias/ironforge-asistencias')
  assert.equal(url.searchParams.get('from'), 'now-7d')
  assert.equal(config.usesDefaultDashboards, true)
})

test('un UID propio desactiva el selector de dashboards', () => {
  const config = grafanaSettings({
    VITE_GRAFANA_BASE_URL: 'http://localhost:3000',
    VITE_GRAFANA_DASHBOARD_UID: 'mi-dashboard',
  })
  assert.equal(config.usesDefaultDashboards, false)
  // El componente no pasa dashboardKey cuando el UID es propio.
  assert.equal(new URL(dashboardUrl(config, '30d')).pathname, '/d/mi-dashboard/ironforge-admin')
})

test('los dashboards del selector existen en el provisioning', () => {
  const dashboardsDir = fileURLToPath(new URL('../../grafana/dashboards/', import.meta.url))
  const files = readdirSync(dashboardsDir).filter((name) => name.endsWith('.json'))
  const provisionedUids = new Set(
    files.map((name) => JSON.parse(readFileSync(`${dashboardsDir}${name}`, 'utf8')).uid),
  )
  for (const dashboard of GRAFANA_DASHBOARDS) {
    assert.ok(provisionedUids.has(dashboard.uid), `falta el archivo aprovisionado para ${dashboard.uid}`)
  }
})

console.log('Todas las pruebas de grafana-config.test.mjs passed.')
