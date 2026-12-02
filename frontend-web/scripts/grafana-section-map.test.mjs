import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { dashboardUrl, findDashboard, grafanaSettings } from '../src/lib/grafanaConfig.js'
import {
  grafanaDashboardsForSection,
  SECTION_GRAFANA_DASHBOARDS,
} from '../src/lib/grafanaSectionMap.js'

const adminPanelSource = readFileSync(
  new URL('../src/components/admin/AdminPanel.jsx', import.meta.url),
  'utf8',
)

test('cada sección con gráfico apunta a dashboards existentes', () => {
  for (const [sectionKey, charts] of Object.entries(SECTION_GRAFANA_DASHBOARDS)) {
    assert.ok(charts.length > 0, `la sección ${sectionKey} no define dashboards`)
    for (const chart of charts) {
      assert.ok(chart.key, `falta la clave del dashboard en ${sectionKey}`)
      assert.ok(chart.title, `falta el título del dashboard en ${sectionKey}`)
      assert.ok(findDashboard(chart.key), `el dashboard ${chart.key} no existe en la configuración`)
    }
  }
})

test('mapa de secciones del panel administrativo', () => {
  const esperado = {
    dashboard: ['resumen'],
    attendance: ['asistencias'],
    clients: ['membresias'],
    cash: ['caja'],
    cashAudit: ['caja'],
    reports: ['resumen'],
    finance: ['ingresos', 'ventas'],
    plans: ['planes'],
    products: ['stock'],
  }
  for (const [sectionKey, keys] of Object.entries(esperado)) {
    assert.deepEqual(
      grafanaDashboardsForSection(sectionKey).map((chart) => chart.key),
      keys,
      `mapeo incorrecto para ${sectionKey}`,
    )
  }
})

test('staff, settings y metrics no incrustan gráfico por sección', () => {
  for (const sectionKey of ['staff', 'settings', 'metrics', 'no-existe']) {
    assert.deepEqual(grafanaDashboardsForSection(sectionKey), [])
  }
})

test('cada sección del mapa se usa realmente en AdminPanel', () => {
  for (const sectionKey of Object.keys(SECTION_GRAFANA_DASHBOARDS)) {
    const usar = `<SectionGrafanaCharts sectionKey="${sectionKey}" />`
    assert.ok(adminPanelSource.includes(usar), `AdminPanel no renderiza el gráfico de ${sectionKey}`)
  }
  assert.ok(adminPanelSource.includes('AdminGrafanaPanel'), 'Métricas debe conservar el panel completo')
})

test('las URLs incrustadas usan el rango por defecto de 90 días', () => {
  const config = grafanaSettings({ VITE_GRAFANA_BASE_URL: 'http://127.0.0.1:3000' })
  for (const charts of Object.values(SECTION_GRAFANA_DASHBOARDS)) {
    for (const chart of charts) {
      const url = new URL(dashboardUrl(config, '90d', chart.key))
      const dashboard = findDashboard(chart.key)
      assert.equal(url.pathname, `/d/${dashboard.uid}/${dashboard.slug}`)
      assert.equal(url.searchParams.get('from'), 'now-90d')
      assert.equal(url.searchParams.get('to'), 'now')
    }
  }
})

console.log('Todas las pruebas de grafana-section-map.test.mjs passed.')
