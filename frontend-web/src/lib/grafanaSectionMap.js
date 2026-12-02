// Relación entre las secciones del panel administrativo y los dashboards de
// Grafana que se incrustan en cada una. Es una tabla pura: no importa React ni
// lee variables de entorno, así se puede validar en las pruebas de CI.
//
// Las claves deben existir en GRAFANA_DASHBOARDS (src/lib/grafanaConfig.js).
// Las secciones ausentes (staff, settings, metrics) no llevan gráfico: metrics
// ya muestra el selector completo con AdminGrafanaPanel.

export const SECTION_GRAFANA_DASHBOARDS = Object.freeze({
  dashboard: [{ key: 'resumen', title: 'Resumen general' }],
  attendance: [{ key: 'asistencias', title: 'Asistencias' }],
  clients: [{ key: 'membresias', title: 'Estado de membresías' }],
  cash: [{ key: 'caja', title: 'Caja y cobros' }],
  cashAudit: [{ key: 'caja', title: 'Auditoría de caja' }],
  reports: [{ key: 'resumen', title: 'Resumen general' }],
  finance: [
    { key: 'ingresos', title: 'Ingresos' },
    { key: 'ventas', title: 'Ventas POS' },
  ],
  plans: [{ key: 'planes', title: 'Planes activos' }],
  products: [{ key: 'stock', title: 'Stock bajo' }],
})

/** Devuelve los dashboards a mostrar en una sección; lista vacía si no aplica. */
export function grafanaDashboardsForSection(sectionKey) {
  return SECTION_GRAFANA_DASHBOARDS[sectionKey] ?? []
}
