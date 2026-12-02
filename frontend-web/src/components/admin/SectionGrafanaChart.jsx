import { useMemo, useState } from 'react'
import { ExternalLink, RefreshCw } from 'lucide-react'
import {
  dashboardUrl,
  findDashboard,
  grafanaSettings,
  GRAFANA_RANGES,
} from '../../lib/grafanaConfig.js'

/**
 * Gráfico de Grafana incrustado en una sección del panel administrativo.
 * Es solo lectura: si no hay URL configurada no se muestra nada y la sección
 * sigue funcionando con sus controles habituales.
 */
export default function SectionGrafanaChart({
  dashboardKey,
  rangeKey = '90d',
  title,
  heightClass = 'h-[300px]',
}) {
  const config = useMemo(() => grafanaSettings(import.meta.env ?? {}), [])
  const [reloadKey, setReloadKey] = useState(0)
  const [failed, setFailed] = useState(false)

  const dashboard = findDashboard(dashboardKey)
  if (!config.configured || !dashboard) return null

  const src = dashboardUrl(config, rangeKey, dashboardKey)
  const label = title ?? dashboard.label
  const rangeLabel = GRAFANA_RANGES[rangeKey]?.label ?? GRAFANA_RANGES['90d'].label

  return (
    <section className="mb-6 rounded-2xl border border-line bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-accent">
            Datos en Grafana · {label}
          </h2>
          <p className="text-xs text-muted">{rangeLabel} · vista agregada de solo lectura.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-line px-3 text-xs text-white transition hover:border-accent"
            onClick={() => { setReloadKey((value) => value + 1); setFailed(false) }}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Recargar
          </button>
          <a
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-accent bg-accent/10 px-3 text-xs text-accent"
            href={src}
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir en Grafana <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {failed && (
        <p role="alert" className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          No se pudo cargar este dashboard. Comprueba que Grafana esté encendido y accesible.
        </p>
      )}

      <iframe
        key={`${src}|${reloadKey}`}
        src={src}
        title={`Dashboard de ${label} en Grafana`}
        className={`w-full rounded-xl border border-line bg-surface ${heightClass}`}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    </section>
  )
}
