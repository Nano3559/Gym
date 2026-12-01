// Investigación: pronóstico zero-shot del modelo nuevo para filas de DIETFITS. Nunca se empaqueta en la app.
// Entrada por fila: [peso_inicial_kg, ingesta_inicial_kcal_día | null, gasto_inicial_kcal_día | null].
// Salida: cambio previsto de peso a 84 días (kg). El modelo nuevo no conoce la dieta asignada.
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { prepareForecast, initCalibration, CALIBRATION_CONFIG } from '../../frontend-web/src/lib/energyCalibration.js'
import { FORECAST_CONFIG } from '../../frontend-web/src/lib/forecast.js'

// Perfil FIJO y congelado (DIETFITS no entrega sexo, edad ni talla en las variables del protocolo):
// solo fija la fracción grasa para la densidad energética. No se ajusta con el test.
export const FROZEN_PROFILE = Object.freeze({ bmi: 33, age: 40, male: false })
export const HORIZON_DAYS = 84

export function snapshotForecast([weight, intake, expenditure], { horizon = HORIZON_DAYS, profile = FROZEN_PROFILE } = {}) {
  if (!Number.isFinite(weight)) throw new Error('Falta el peso inicial.')
  const hasIntake = Number.isFinite(intake) && intake > 0
  const hasExp = Number.isFinite(expenditure) && expenditure > 0
  // La ingesta basal del estudio es un promedio recordado; se presenta como 3 días completos (mínimo del modelo).
  const days = [0, -1, -2].map((t, i) => ({ t, weightKg: i === 0 ? weight : null, mealsComplete: hasIntake, loggedKcal: hasIntake ? intake : null }))
  const cfg = { ...CALIBRATION_CONFIG, energyFeedback: FORECAST_CONFIG.energyFeedback, fuseSlope: FORECAST_CONFIG.fuseSlope, ratePriorSd: FORECAST_CONFIG.ratePriorSd }
  const state = hasExp ? initCalibration({ formulaKcal: expenditure, profile, config: cfg }) : null
  const prep = prepareForecast({ days, asOf: 0, state, profile, formulaKcal: hasExp ? expenditure : null, config: cfg })
  if (!prep.ready) throw new Error(prep.reason)
  const r = prep.at(horizon)
  return { changeKg: r.point - prep.anchor, sd: r.sd, basis: r.basis }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = JSON.parse(await readFile(process.argv[2], 'utf8'))
  process.stdout.write(JSON.stringify(rows.map((row) => snapshotForecast(row.map((v) => (v === null ? null : Number(v)))).changeKg)))
}
