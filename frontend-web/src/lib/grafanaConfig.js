// Configuración del panel de Grafana para el administrador.
//
// Solo se leen variables con prefijo VITE_ (públicas por diseño). Aquí NO se
// guarda ningún token de Grafana ni credencial de base de datos: la
// autenticación ocurre en Grafana, no en el navegador de la aplicación.

export const GRAFANA_RANGES = Object.freeze({
  '24h': { label: 'Últimas 24 h', from: 'now-24h', to: 'now' },
  '7d': { label: 'Últimos 7 días', from: 'now-7d', to: 'now' },
  '30d': { label: 'Últimos 30 días', from: 'now-30d', to: 'now' },
  '90d': { label: 'Últimos 90 días', from: 'now-90d', to: 'now' },
})

// Un dashboard por dato del gimnasio, además del resumen general.
// Los uid deben coincidir con los archivos de grafana/dashboards/*.json.
export const GRAFANA_DASHBOARDS = Object.freeze([
  { key: 'resumen', label: 'Resumen general', uid: 'ironforge-admin', slug: 'ironforge-admin' },
  { key: 'ingresos', label: 'Ingresos', uid: 'ironforge-ingresos', slug: 'ironforge-ingresos' },
  { key: 'ventas', label: 'Ventas POS', uid: 'ironforge-ventas-pos', slug: 'ironforge-ventas-pos' },
  { key: 'asistencias', label: 'Asistencias', uid: 'ironforge-asistencias', slug: 'ironforge-asistencias' },
  { key: 'membresias', label: 'Membresías', uid: 'ironforge-membresias', slug: 'ironforge-membresias' },
  { key: 'planes', label: 'Planes activos', uid: 'ironforge-planes', slug: 'ironforge-planes' },
  { key: 'caja', label: 'Caja', uid: 'ironforge-caja', slug: 'ironforge-caja' },
  { key: 'stock', label: 'Stock bajo', uid: 'ironforge-stock', slug: 'ironforge-stock' },
])

const DEFAULT_DASHBOARD_UID = 'ironforge-admin'

/** Acepta solo orígenes http(s) con host; bloquea esquemas como javascript:. */
export function isHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname)
  } catch {
    return false
  }
}

/** Lee la configuración desde un objeto inyectable (import.meta.env en la app). */
export function grafanaSettings(env = {}) {
  const baseUrl = String(env?.VITE_GRAFANA_BASE_URL ?? '').trim().replace(/\/+$/, '')
  const dashboardUid = String(env?.VITE_GRAFANA_DASHBOARD_UID ?? DEFAULT_DASHBOARD_UID).trim()
  const orgId = String(env?.VITE_GRAFANA_ORG_ID ?? '1').trim() || '1'
  return {
    baseUrl,
    dashboardUid,
    orgId,
    configured: isHttpUrl(baseUrl) && Boolean(dashboardUid),
    usesDefaultDashboards: !dashboardUid || dashboardUid === DEFAULT_DASHBOARD_UID,
  }
}

/** Busca un dashboard por clave; devuelve null si no existe. */
export function findDashboard(key) {
  return GRAFANA_DASHBOARDS.find((dashboard) => dashboard.key === key) ?? null
}

/**
 * Construye la URL embebible del dashboard con el rango temporal elegido.
 * Si no se pasa dashboardKey se usa el UID de la configuración (compatible
 * con instalaciones que apuntan a un dashboard propio).
 */
export function dashboardUrl(settings, rangeKey = '7d', dashboardKey = null) {
  if (!settings?.baseUrl || !settings?.dashboardUid) return null
  const range = GRAFANA_RANGES[rangeKey] ?? GRAFANA_RANGES['7d']
  const selected = dashboardKey ? findDashboard(dashboardKey) : null
  const uid = selected?.uid ?? settings.dashboardUid
  const slug = selected?.slug ?? 'ironforge-admin'
  const url = new URL(`/d/${encodeURIComponent(uid)}/${slug}`, settings.baseUrl)
  url.searchParams.set('orgId', settings.orgId || '1')
  url.searchParams.set('from', range.from)
  url.searchParams.set('to', range.to)
  url.searchParams.set('refresh', '5m')
  return url.toString()
}
