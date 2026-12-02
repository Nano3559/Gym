import { useMemo, useState } from 'react'
import { ExternalLink, RefreshCw } from 'lucide-react'
import {
  dashboardUrl,
  findDashboard,
  grafanaSettings,
  GRAFANA_DASHBOARDS,
  GRAFANA_RANGES,
} from '../../lib/grafanaConfig.js'

// Panel de solo lectura. Si no hay URL configurada se muestra la guía en vez de
// un iframe roto; la aplicación sigue funcionando igual.
export default function AdminGrafanaPanel() {
  const config = useMemo(() => grafanaSettings(import.meta.env ?? {}), [])
  const [dashboardKey, setDashboardKey] = useState('resumen')
  const [range, setRange] = useState('7d')
  const [reloadKey, setReloadKey] = useState(0)
  const [failed, setFailed] = useState(false)

  if (!config.configured) {
    return (
      <section className="space-y-3 rounded-2xl border border-line bg-card p-5 text-white">
        <h2 className="text-xl font-semibold">Métricas con Grafana</h2>
        <p className="text-sm text-muted">
          Todavía no se configuró la URL de Grafana. Define <code>VITE_GRAFANA_BASE_URL</code> y,
          si usas otro UID, <code>VITE_GRAFANA_DASHBOARD_UID</code> en <code>frontend-web/.env.local</code> y
          reinicia el servidor de desarrollo. La guía completa está en <code>docs/GRAFANA-ADMIN.md</code>.
        </p>
        <p className="text-xs text-muted">
          Este panel es de solo lectura: nunca se introduce aquí una clave de servicio ni una contraseña.
        </p>
      </section>
    )
  }

  // Con un UID propio se respeta ese dashboard; con la configuración estándar
  // se muestra un selector porque cada dato tiene su propio dashboard.
  const selectedKey = config.usesDefaultDashboards ? dashboardKey : null
  const selected = selectedKey ? findDashboard(selectedKey) : null
  const label = selected?.label ?? 'Resumen general'
  const src = dashboardUrl(config, range, selectedKey)

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Métricas del gimnasio</h2>
          <p className="text-sm text-muted">
            {label} · datos de Supabase actualizados automáticamente.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {config.usesDefaultDashboards && (
            <label className="grid gap-1 text-xs text-muted">
              Dashboard
              <select
                aria-label="Dashboard de Grafana"
                className="min-h-12 rounded-xl border border-line bg-card px-3 text-sm text-white"
                value={dashboardKey}
                onChange={(event) => { setDashboardKey(event.target.value); setFailed(false) }}
              >
                {GRAFANA_DASHBOARDS.map((dashboard) => (
                  <option key={dashboard.key} value={dashboard.key}>{dashboard.label}</option>
                ))}
              </select>
            </label>
          )}
          <label className="grid gap-1 text-xs text-muted">
            Rango
            <select
              aria-label="Rango temporal de Grafana"
              className="min-h-12 rounded-xl border border-line bg-card px-3 text-sm text-white"
              value={range}
              onChange={(event) => { setRange(event.target.value); setFailed(false) }}
            >
              {Object.entries(GRAFANA_RANGES).map(([key, value]) => (
                <option key={key} value={key}>{value.label}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-line bg-card px-3 text-sm text-white transition hover:border-accent"
            onClick={() => { setReloadKey((value) => value + 1); setFailed(false) }}
          >
            <RefreshCw className="h-4 w-4" /> Recargar
          </button>
          <a
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-accent bg-accent/10 px-3 text-sm text-accent"
            href={src}
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir en Grafana <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </div>

      {failed && (
        <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          No se pudo cargar el dashboard. Comprueba que Grafana esté encendido, que el UID sea correcto
          y que tengas sesión iniciada en Grafana en este navegador.
        </p>
      )}

      <iframe
        key={`${src}|${reloadKey}`}
        src={src}
        title={`Dashboard de ${label} en Grafana`}
        className="h-[75vh] w-full rounded-2xl border border-line bg-surface"
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />

      <p className="text-xs text-muted">
        Los datos se leen con un usuario de base de datos de solo lectura. El panel no expone credenciales
        de Supabase ni de Grafana al navegador de la aplicación.
      </p>
    </section>
  )
}
