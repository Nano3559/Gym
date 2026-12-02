// Sprint 4: calibra y evalúa los intervalos de previsión (7, 28 y 84 días), la confianza y la fecha de meta.
//   node research/weight-model/forecast-eval.mjs [--users 1500] [--seed 20261126] [--default balance|fusión] [--write-calibration true]
// Calibración: personas de índice par del escenario base. Prueba: impares del base y todas las personas de los demás escenarios.
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { simulateUser } from './simulator.mjs'
import { observedTarget, trueTarget } from './evaluate.mjs'
import { errorStats, conformalQuantile } from './metrics.mjs'
import { CALIBRATION_CONFIG, initCalibration, observeExpenditure, reviseCalibration, prepareForecast } from '../../frontend-web/src/lib/energyCalibration.js'
import { FORECAST_CONFIG, confidenceLevel, capChange, goalDateRange, quantileFor } from '../../frontend-web/src/lib/forecast.js'

const here = dirname(fileURLToPath(import.meta.url))
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []))
const USERS = Number(args.users ?? 1500), SEED = Number(args.seed ?? 20261126), DEFAULT = args.default ?? 'fusión + contracción 0,03'
const outFile = args.out ?? join(here, 'results', 'forecast-v1.json')
const calFile = join(here, '..', '..', 'frontend-web', 'src', 'lib', 'forecastCalibration.js')
const HORIZONS = Object.values(FORECAST_CONFIG.horizons) // 7, 28, 84
const LEVELS = [0.8, 0.9]
const SCENARIOS = ['base', 'baja', 'alta', 'aguaBaja', 'aguaAlta', 'registroExacto']
const VARIANTS = {
  balance: { ...CALIBRATION_CONFIG, energyFeedback: FORECAST_CONFIG.energyFeedback },
  'fusión': { ...CALIBRATION_CONFIG, energyFeedback: FORECAST_CONFIG.energyFeedback, fuseSlope: true },
  'fusión + contracción 0,03': { ...CALIBRATION_CONFIG, energyFeedback: FORECAST_CONFIG.energyFeedback, fuseSlope: FORECAST_CONFIG.fuseSlope, ratePriorSd: FORECAST_CONFIG.ratePriorSd },
  'fusión + contracción 0,02': { ...CALIBRATION_CONFIG, energyFeedback: FORECAST_CONFIG.energyFeedback, fuseSlope: true, ratePriorSd: 0.02 },
}
const daysOf = (u) => u.day.map((_, t) => ({ t, weightKg: u.observed[t], mealsComplete: u.mealsComplete[t], loggedKcal: u.loggedIntake[t], formulaKcal: u.appTotal[t], formulaComplete: u.eligible[t] }))

function runUser(u, cfg, table = null) {
  const days = daysOf(u), profile = { bmi: u.bmi, age: u.age, male: u.male }
  const firstW = days.find((d) => d.weightKg != null)?.t
  if (firstW == null) return { rows: [], goals: [] }
  let state = null
  const rows = [], goals = []
  for (let t = firstW; t < u.day.length; t++) {
    const k = t - firstW
    if (!(k < 14 || k % 7 === 0)) continue
    const upto = days.slice(0, t + 1)
    const recent = upto.filter((d) => d.formulaKcal != null).slice(-7)
    if (!recent.length) continue
    const formulaNow = recent.reduce((s, d) => s + d.formulaKcal, 0) / recent.length
    if (!state) state = initCalibration({ formulaKcal: formulaNow, profile, config: cfg })
    if (k % 7 === 0 || state.revisions === 0) state = reviseCalibration(state, observeExpenditure({ days: upto, asOf: t, profile, firstT: 0, config: cfg }), t, cfg).state
    const prep = prepareForecast({ days: upto, asOf: t, state, profile, formulaKcal: formulaNow, config: cfg })
    if (!prep.ready) continue
    const tier = confidenceLevel({ days: upto, asOf: t, state }).level
    const maxKg = FORECAST_CONFIG.maxWeeklyFraction * prep.anchor
    for (const h of HORIZONS) {
      if (t + h >= u.day.length) continue
      const yo = observedTarget(u, t, h)
      if (yo == null) continue
      const r = prep.at(h)
      const point = capChange(r.point, prep.anchor, r.distance, maxKg)
      rows.push({ u: u.index, h, k, tier, point, rawPoint: r.point, sd: r.sd, anchor: prep.anchor, yo, goal: u.goal })
    }
    if (table && u.goal === 'lose' && k >= 14 && k % 7 === 0 && t + 84 < u.day.length) {
      const target = prep.anchor - Math.max(1, 0.02 * prep.anchor)
      const g = goalDateRange({ prep, goal: { targetKg: target }, maxKgPerWeek: maxKg, table, tier })
      let actual = null
      for (let d = 1; d <= 84; d++) if (trueTarget(u, t, d) <= target) { actual = d; break }
      goals.push({ u: u.index, tier, status: g.status, earliest: g.earliestDays ?? null, central: g.centralDays ?? null, latest: g.latestDays ?? null, actual })
    }
  }
  return { rows, goals }
}

const simulate = (scenario, parity = null) => Array.from({ length: USERS }, (_, i) => i).filter((i) => parity == null || i % 2 === parity).map((i) => simulateUser({ seed: SEED, scenario, index: i }))
const qOf = (r, level, table, pooled) => quantileFor(r.h, level, table, pooled ? null : r.tier)
const cover = (rows, table, level, pooled = false) => {
  const ok = rows.filter((r) => Math.abs(r.point - r.yo) <= qOf(r, level, table, pooled) * r.sd).length
  return rows.length ? ok / rows.length : null
}
const widthOf = (rows, table, level, pooled = false) => (rows.length ? rows.reduce((s, r) => s + 2 * qOf(r, level, table, pooled) * r.sd, 0) / rows.length : null)
const stageOf = (k) => (k < 1 ? 'día 1' : k < 7 ? 'días 2-7' : k < 14 ? 'días 8-14' : k < 35 ? 'semanas 3-5' : k < 84 ? 'semanas 6-12' : 'semana 13 en adelante')
const STAGES = ['día 1', 'días 2-7', 'días 8-14', 'semanas 3-5', 'semanas 6-12', 'semana 13 en adelante']

function summarize(rows, table) {
  const out = {}
  for (const h of HORIZONS) {
    const R = rows.filter((r) => r.h === h)
    const per = (keyFn, keys) => Object.fromEntries(keys.map((key) => {
      const rs = R.filter((r) => keyFn(r) === key)
      return [key, rs.length < 30 ? null : {
        n: rs.length, mae: errorStats(rs.map((r) => r.point - r.yo)).mae, constantMae: errorStats(rs.map((r) => r.anchor - r.yo)).mae,
        bias: errorStats(rs.map((r) => r.point - r.yo)).bias, coverage80: cover(rs, table, 0.8), coverage90: cover(rs, table, 0.9), width80: widthOf(rs, table, 0.8),
        coverage80Pooled: cover(rs, table, 0.8, true), width80Pooled: widthOf(rs, table, 0.8, true),
      }]
    }))
    out[h] = {
      n: R.length, users: new Set(R.map((r) => r.u)).size,
      overall: per(() => 'todo', ['todo']).todo,
      byTier: per((r) => r.tier, ['alta', 'media', 'baja']), byStage: per((r) => stageOf(r.k), STAGES),
      rawCapShare: R.filter((r) => r.point !== r.rawPoint).length / (R.length || 1),
    }
  }
  return out
}

const goalSummary = (goals) => {
  const by = {}
  const add = (key, g) => { const b = (by[key] ||= { n: 0, estimada: 0, fuera: 0, inRange: 0, before: 0, after: 0, outCorrect: 0, outWrong: 0, medianWidth: [] }); b.n++; return b }
  for (const g of goals) {
    for (const key of ['todos', `confianza ${g.tier}`]) {
      const b = add(key, g)
      if (g.status === 'estimada') {
        b.estimada++
        const afterLatest = g.latest != null && (g.actual == null || g.actual > g.latest), beforeEarliest = g.actual != null && g.actual < g.earliest
        if (afterLatest) b.after++; else if (beforeEarliest) b.before++; else b.inRange++
        if (g.latest != null) b.medianWidth.push(g.latest - g.earliest)
      } else if (g.status === 'fuera-de-horizonte') { b.fuera++; if (g.actual == null) b.outCorrect++; else b.outWrong++ }
    }
  }
  for (const b of Object.values(by)) { const w = b.medianWidth.sort((a, c) => a - c); b.medianWidth = w.length ? w[Math.floor(w.length / 2)] : null }
  return by
}

const result = { version: 'forecast-v1', seed: SEED, users: USERS, horizons: HORIZONS, config: FORECAST_CONFIG, default: DEFAULT, variants: {} }
const t0 = Date.now()
const baseEvenUsers = simulate('base', 0)
for (const [name, cfg] of Object.entries(VARIANTS)) {
  // Calibración con los residuos del simulador (personas pares del escenario base)
  const calRows = baseEvenUsers.flatMap((u) => runUser(u, cfg).rows)
  const q = {}
  for (const tier of ['todos', 'alta', 'media', 'baja']) {
    q[tier] = {}
    for (const h of HORIZONS) {
      const R = calRows.filter((r) => r.h === h && (tier === 'todos' || r.tier === tier))
      q[tier][h] = Object.fromEntries(LEVELS.map((lv) => [lv, conformalQuantile(R.map((r) => Math.abs(r.point - r.yo) / r.sd), lv)]))
    }
  }
  const table = { calibrated: true, source: `simulador, semilla ${SEED}, ${baseEvenUsers.length} personas`, q }
  const v = { q, calibrationRows: Object.fromEntries(HORIZONS.map((h) => [h, Object.fromEntries(['alta', 'media', 'baja'].map((t) => [t, calRows.filter((r) => r.h === h && r.tier === t).length]))])), scenarios: {} }
  for (const scenario of SCENARIOS) {
    const users = simulate(scenario, scenario === 'base' ? 1 : null)
    const rows = [], goals = []
    for (const u of users) { const r = runUser(u, cfg, table); rows.push(...r.rows); goals.push(...r.goals) }
    v.scenarios[scenario] = { users: users.length, horizons: summarize(rows, table), goals: goalSummary(goals) }
  }
  result.variants[name] = v
  console.error(`${name}: ${((Date.now() - t0) / 1000).toFixed(0)} s`)
}
mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, JSON.stringify(result, null, 1))
if (args['write-calibration'] !== 'false') {
  const q = result.variants[DEFAULT].q
  const fmt = (tier) => `    ${tier}: Object.freeze({\n${HORIZONS.map((h) => `      ${h}: Object.freeze({ 0.8: ${q[tier][h][0.8].toFixed(4)}, 0.9: ${q[tier][h][0.9].toFixed(4)} }),`).join('\n')}\n    }),`
  writeFileSync(calFile, `// Cuantiles conformes de |error|/sd por horizonte (días) y nivel. GENERADO por
// research/weight-model/forecast-eval.mjs con los residuos del simulador (variante «${DEFAULT}»,
// personas pares del escenario base, semilla ${SEED}), un cuantil por nivel de confianza. No editar a mano.
// Son cuantiles de un simulador con supuestos propios: recalibrar con registros reales antes de confiar en la cobertura.
export const FORECAST_CALIBRATION = Object.freeze({
  calibrated: true,
  source: 'simulador (supuestos sin verificar), variante ${DEFAULT}, semilla ${SEED}',
  q: Object.freeze({
${['todos', 'alta', 'media', 'baja'].map(fmt).join('\n')}
  }),
})
`)
}
console.error(`Escrito ${outFile}`)
