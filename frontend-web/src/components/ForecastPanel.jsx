import { useEffect, useState } from 'react'
import { getExperimentalForecast, autoSaveShadow, SHADOW_AUTOSAVE } from '../services/forecastService.js'
import { DISCLAIMER } from '../lib/forecast.js'
import { CALIBRATION_VERSION } from '../lib/energyCalibration.js'
import {
  chartDescription, chartModel, confidenceView, fmtChange, fmtDay, fmtKg, goalText, horizonRows, notReadyMessages, pickScenario,
} from '../lib/forecastView.js'

const ACCENT = '#ff5500'
const kcal = (value) => (Number.isFinite(value) ? `${Math.round(value).toLocaleString('es')} kcal/día` : 'No disponible')

function BandChart({ chart, description }) {
  return (
    <svg viewBox={`0 0 ${chart.width} ${chart.height}`} className="w-full" role="img" aria-label={description}>
      {chart.yTicks.map((tick, i) => (
        <g key={i}>
          <line x1={chart.left} x2={chart.right} y1={tick.y} y2={tick.y} stroke="currentColor" strokeOpacity="0.12" />
          <text x={chart.left - 8} y={tick.y + 4} textAnchor="end" fill="currentColor" fontSize="12">{tick.label}</text>
        </g>
      ))}
      <path d={chart.band} fill={ACCENT} fillOpacity="0.2" stroke={ACCENT} strokeOpacity="0.5" strokeWidth="1" />
      <line x1={chart.left} x2={chart.right} y1={chart.constantY} y2={chart.constantY} stroke="#cbd5e1" strokeWidth="1.5" strokeDasharray="6 4" />
      <path d={chart.center} fill="none" stroke={ACCENT} strokeWidth="2.5" strokeLinejoin="round" />
      {chart.points.map((p, i) => <circle key={i} cx={p.x} cy={p.yPoint} r="4" fill={ACCENT} />)}
      {chart.xTicks.map((tick, i) => tick.show && (
        <text key={i} x={tick.x} y={chart.height - 10} textAnchor={i === 0 ? 'start' : i === chart.xTicks.length - 1 ? 'end' : 'middle'} fill="currentColor" fontSize="12">{tick.label}</text>
      ))}
    </svg>
  )
}

export function ForecastDetails({ data, scenarioId = 'actual', onScenario = () => {} }) {
  const { forecast, asOfDay } = data
  if (!forecast?.ready) {
    return (
      <div className="space-y-2">
        <p className="font-semibold">Todavía no hay una previsión para mostrar</p>
        <ul className="list-disc pl-5 text-sm">{notReadyMessages(forecast).map((m) => <li key={m}>{m}</li>)}</ul>
        <p className="text-sm text-muted">Se necesitan pesajes recientes y algunos días con la alimentación completa en el diario. Mientras tanto, la proyección de 7 días sigue disponible arriba.</p>
      </div>
    )
  }
  const scenario = pickScenario(forecast, scenarioId)
  const rows = horizonRows({ forecast, scenario, asOfDay })
  const chart = chartModel({ anchorKg: forecast.anchorKg, horizons: scenario.horizons })
  const confidence = confidenceView(forecast.confidence)
  const goal = goalText(forecast.goal, asOfDay)
  const percent = Math.round((forecast.level ?? 0.8) * 100)
  return (
    <div className="space-y-4">
      <p role="status"><strong>{confidence.label}.</strong> {confidence.reasons.join(' ')}</p>
      <p>Peso de referencia al {fmtDay(asOfDay)}: <strong>{fmtKg(forecast.anchorKg)}</strong>.</p>
      <p className="text-sm text-muted">
        Gasto que mejor explica tu peso con lo que registraste: {kcal(forecast.expenditureKcal)} · ingesta registrada: {kcal(forecast.intakeKcal)}. No es una medición de tu gasto real: absorbe también lo que falte registrar.
      </p>

      {forecast.scenarios.length > 0 && (
        <fieldset className="space-y-1 rounded-xl border border-line p-3">
          <legend className="px-1 text-sm font-semibold">Si en las próximas semanas…</legend>
          {forecast.scenarios.map((s) => (
            <label key={s.id} className="flex min-h-12 cursor-pointer items-center gap-3 text-sm">
              <input type="radio" name="forecast-scenario" value={s.id} checked={scenario.id === s.id} onChange={() => onScenario(s.id)} className="h-5 w-5 accent-[#ff5500]" />
              <span>{s.label} <span className="text-muted">(≈ {kcal(s.intakeKcal)}{s.floorApplied ? ', se aplicó el mínimo calórico' : ''})</span></span>
            </label>
          ))}
        </fieldset>
      )}

      {chart ? (
        <figure className="space-y-2">
          <BandChart chart={chart} description={chartDescription({ rows, anchorKg: forecast.anchorKg, level: forecast.level })} />
          <figcaption className="text-xs text-muted">Línea naranja: lo más probable. Zona naranja: rango del {percent} %. Línea punteada: si tu peso no cambiara. Entre puntos se une con rectas solo como guía visual.</figcaption>
        </figure>
      ) : <p>No hay valores válidos para dibujar el gráfico.</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="pb-2 text-left text-sm text-muted">Escenario: {scenario.label}. Rango del {percent} %.</caption>
          <thead><tr><th scope="col" className="py-1 pr-3">Plazo</th><th scope="col" className="py-1 pr-3">Fecha</th><th scope="col" className="py-1 pr-3">Más probable</th><th scope="col" className="py-1 pr-3">Rango</th><th scope="col" className="py-1">Cambio</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.days} className="border-t border-line">
                <th scope="row" className="py-2 pr-3 font-semibold">{r.label}</th>
                <td className="py-2 pr-3">{fmtDay(r.targetDay)}</td>
                <td className="py-2 pr-3">{fmtKg(r.point)}</td>
                <td className="py-2 pr-3">{fmtKg(r.lo)} a {fmtKg(r.hi)}</td>
                <td className="py-2">{fmtChange(r.changeKg)}{r.capped ? ' (limitado)' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {goal && <p className="text-sm">{goal.text}</p>}
      {forecast.warnings?.length > 0 && <ul className="list-disc pl-5 text-sm text-amber-300">{forecast.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}

      <p className="text-xs text-muted">
        Los rangos se calibraron con datos simulados. Con personas reales todavía no se han comprobado y pueden ser más optimistas de lo que ocurre en la práctica. En las pruebas con el simulador este método aún no supera a «tu peso no cambia» a 7 días, por eso la proyección de 7 días sigue siendo la principal.
      </p>
      <details className="text-xs text-muted">
        <summary className="min-h-12 cursor-pointer py-3">Detalle técnico del método</summary>
        <p>Método {CALIBRATION_VERSION}. Intervalos: {forecast.intervalSource}. El gasto parte de la fórmula de la aplicación y se corrige con tus datos, como máximo 25 kcal/día por semana.</p>
      </details>
      <p className="text-xs text-muted">{DISCLAIMER}</p>
    </div>
  )
}

export default function ForecastPanel({ timezone, refreshToken }) {
  const [state, setState] = useState({ key: '', data: null, error: '' })
  const [scenarioId, setScenarioId] = useState('actual')
  const key = `${timezone}|${refreshToken ?? ''}`

  useEffect(() => {
    let live = true
    getExperimentalForecast(timezone)
      .then((data) => {
        if (!live) return
        setState({ key, data, error: '' })
        if (data.ready) void autoSaveShadow(timezone)
      })
      .catch((e) => { if (live) setState({ key, data: null, error: e.code === 'PGRST202' ? 'Aplica las migraciones pendientes para ver la previsión.' : e.message || 'No se pudo calcular la previsión.' }) })
    return () => { live = false }
  }, [timezone, refreshToken, key])

  const current = state.key === key ? state : null
  return (
    <section className="space-y-3 rounded-xl border border-line p-4" aria-labelledby="forecast-title">
      <h4 id="forecast-title" className="text-lg font-bold">Estimación a 12 semanas (experimental)</h4>
      <p className="text-sm text-muted">
        Calcula cómo podría moverse tu peso a partir de lo que comes y de cómo entrenas, y se ajusta con tus propios registros. Complementa la proyección de 7 días; no la reemplaza.
      </p>
      {current?.error && <p role="alert" className="text-red-300">{current.error}</p>}
      {!current && <p role="status">Calculando la previsión…</p>}
      {current?.data && <ForecastDetails data={current.data} scenarioId={scenarioId} onScenario={setScenarioId} />}
      {SHADOW_AUTOSAVE && current?.data?.ready && (
        <p className="text-xs text-muted">Una vez por semana guardamos una copia de este pronóstico para evaluar si el método acierta. Solo tú la ves. Puedes suspender las estimaciones en Mi progreso.</p>
      )}
    </section>
  )
}
