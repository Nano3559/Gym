// Sprint 5: compuerta para convertir el modelo nuevo en predeterminado. Reglas en gate-v1.json (congeladas).
//   node research/weight-model/gate-eval.mjs [--users 1000] [--seed 20261126] [--dietfits <backtest-newmodel.json>]
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { simulateUser } from './simulator.mjs'
import { evaluateUser, scheduledOrigins, observedTarget } from './evaluate.mjs'
import { errorStats, clusterBootstrapMean, coverage, CRITERIA, requiredMae } from './metrics.mjs'
import { CALIBRATION_CONFIG, initCalibration, observeExpenditure, reviseCalibration, prepareForecast } from '../../frontend-web/src/lib/energyCalibration.js'
import { FORECAST_CONFIG, confidenceLevel, capChange, quantileFor } from '../../frontend-web/src/lib/forecast.js'
import { FORECAST_CALIBRATION } from '../../frontend-web/src/lib/forecastCalibration.js'

const here = dirname(fileURLToPath(import.meta.url))
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []))
const USERS = Number(args.users ?? 1000), SEED = Number(args.seed ?? 20261126)
const gate = JSON.parse(readFileSync(join(here, 'gate-v1.json'), 'utf8'))
const H = gate.simulator.horizon_days
const cfg = { ...CALIBRATION_CONFIG, energyFeedback: FORECAST_CONFIG.energyFeedback, fuseSlope: FORECAST_CONFIG.fuseSlope, ratePriorSd: FORECAST_CONFIG.ratePriorSd }
const daysOf = (u) => u.day.map((_, t) => ({ t, weightKg: u.observed[t], mealsComplete: u.mealsComplete[t], loggedKcal: u.loggedIntake[t], formulaKcal: u.appTotal[t] }))

function newModelRows(u) {
  const days = daysOf(u), profile = { bmi: u.bmi, age: u.age, male: u.male }
  const origins = new Set(scheduledOrigins(u.day.length))
  const firstW = days.find((d) => d.weightKg != null)?.t
  if (firstW == null) return []
  let state = null
  const out = []
  for (let t = firstW; t < u.day.length; t++) {
    const k = t - firstW
    if (!(k < 14 || k % 7 === 0 || origins.has(t))) continue
    const upto = days.slice(0, t + 1)
    const recent = upto.filter((d) => d.formulaKcal != null).slice(-7)
    if (!recent.length) continue
    const formulaNow = recent.reduce((s, d) => s + d.formulaKcal, 0) / recent.length
    if (!state) state = initCalibration({ formulaKcal: formulaNow, profile, config: cfg })
    if (k % 7 === 0 || state.revisions === 0) state = reviseCalibration(state, observeExpenditure({ days: upto, asOf: t, profile, firstT: 0, config: cfg }), t, cfg).state
    if (!origins.has(t)) continue
    const prep = prepareForecast({ days: upto, asOf: t, state, profile, formulaKcal: formulaNow, config: cfg })
    if (!prep.ready) continue
    const tier = confidenceLevel({ days: upto, asOf: t, state }).level
    const r = prep.at(H)
    const point = capChange(r.point, prep.anchor, r.distance, FORECAST_CONFIG.maxWeeklyFraction * prep.anchor)
    out.push({ a: t, point, sd: r.sd, tier })
  }
  return out
}

function runScenario(scenario) {
  const rows = []
  for (let i = 0; i < USERS; i++) {
    const u = simulateUser({ seed: SEED, scenario, index: i })
    const nm = new Map(newModelRows(u).map((r) => [r.a, r]))
    for (const rec of evaluateUser(u).records) {
      if (rec.h !== H || rec.yo == null) continue
      rows.push({ u: i, a: rec.a, yo: rec.yo, anchor: rec.anchor, yt: rec.yt, ca: rec.m['constant-anchor']?.[0] ?? null, v2: rec.m['observed-weekly-v2']?.[0] ?? null, nm: nm.get(rec.a) ?? null })
    }
  }
  return rows
}

const absErr = (r, key) => Math.abs((key === 'nm' ? r.nm.point : r[key]) - r.yo)
function evaluate(scenario, rows) {
  const C = rows.filter((r) => r.ca != null && r.v2 != null && r.nm)
  const mae = (key, set = C) => errorStats(set.map((r) => (key === 'nm' ? r.nm.point : r[key]) - r.yo)).mae
  const refName = mae('v2') <= mae('ca') ? 'v2' : 'ca'
  const refMae = mae(refName)
  const need = requiredMae(refMae)
  const paired = clusterBootstrapMean(C.map((r) => ({ u: r.u, d: absErr(r, 'nm') - absErr(r, refName) })), { reps: 2000, seed: 7 })
  const bias = errorStats(C.map((r) => r.nm.point - r.yo)).bias
  // Cobertura al 90 % solo con personas impares del escenario base (la tabla se calibró con las pares)
  const T = scenario === 'base' ? C.filter((r) => r.u % 2 === 1) : C
  const covRows = T.map((r) => { const q = quantileFor(H, 0.9, FORECAST_CALIBRATION, r.nm.tier); return { y: r.yo, lo: r.nm.point - q * r.nm.sd, hi: r.nm.point + q * r.nm.sd } })
  const covObj = coverage(covRows), cov = covObj?.coverage ?? null
  const width = covRows.reduce((s, r) => s + (r.hi - r.lo), 0) / (covRows.length || 1)
  const oracleMae = errorStats(C.map((r) => r.yt - r.yo)).mae
  // Conjunto amplio: todo origen con ancla y resultado observable que el modelo nuevo cubre
  const W = rows.filter((r) => r.ca != null && r.nm)
  const wide = { n: W.length, newMae: mae('nm', W), constantMae: mae('ca', W), newMinusConstant: clusterBootstrapMean(W.map((r) => ({ u: r.u, d: absErr(r, 'nm') - absErr(r, 'ca') })), { reps: 2000, seed: 7 }) }
  return {
    scenario, commonN: C.length, users: new Set(C.map((r) => r.u)).size, reference: refName, referenceMae: refMae,
    newMae: mae('nm'), constantMae: mae('ca'), v2Mae: mae('v2'), oracleMae, requiredMae: need, requiredGainKg: refMae - need, floorReachable: need > oracleMae,
    newMinusReference: paired, biasKg: bias, coverage90: cov, width90Kg: width, wide,
    checks: {
      maeGain: mae('nm') <= need, boundPositive: paired.hi != null && paired.hi < 0,
      bias: Math.abs(bias) <= CRITERIA.maxAbsBiasKg, coverage: cov != null && cov >= CRITERIA.minCoverage, width: width <= CRITERIA.maxWidthKg,
      notWorseThanReference: mae('nm') <= refMae,
    },
  }
}

const scenarios = {}
for (const s of [gate.simulator.primary_scenario, ...gate.simulator.robustness_scenarios]) { scenarios[s] = evaluate(s, runScenario(s)); console.error(`${s}: listo`) }
const p = scenarios[gate.simulator.primary_scenario].checks
const primaryPass = p.maeGain && p.boundPositive && p.bias && p.coverage && p.width
const robustPass = gate.simulator.robustness_scenarios.every((s) => scenarios[s].checks.notWorseThanReference)
const dietfitsFile = args.dietfits && existsSync(args.dietfits) ? JSON.parse(readFileSync(args.dietfits, 'utf8')) : null
const dietfits = dietfitsFile ? { evidence: 'exploratorio (test ya observado)', ...dietfitsFile.non_worsening, newMae: dietfitsFile.metrics.new_model.mae_kg } : null
const dfPass = dietfits ? dietfits.lower_95_of_reference_minus_new_kg >= -gate.dietfits.non_worsening_tolerance_kg : null
const makeDefault = primaryPass && robustPass && dfPass === true
const decision = {
  simulatorPrimary: primaryPass, simulatorRobustness: robustPass, dietfitsNonWorsening: dfPass, makeDefault,
  outcome: makeDefault ? 'new-model-default' : 'scenario-tool-only-keep-observed-weekly-v2',
  reasons: [
    ...(primaryPass ? [] : ['No cumple todos los criterios de AGENTE-HITO4.md §4 en el simulador base: ' + Object.entries(p).filter(([k, v]) => k !== 'notWorseThanReference' && !v).map(([k]) => k).join(', ')]),
    ...(robustPass ? [] : ['Es peor que la referencia en algún escenario de robustez.']),
    ...(dfPass === null ? ['Falta el backtest de DIETFITS: la compuerta queda cerrada.'] : dfPass ? [] : ['Empeora respecto de la mejor referencia en DIETFITS más allá de la tolerancia.']),
  ],
}
const result = { version: 'gate-eval-v1', gateVersion: gate.version, seed: SEED, users: USERS, horizonDays: H, scenarios, dietfits, decision }
writeFileSync(join(here, 'results', 'gate-v1.json'), JSON.stringify(result, null, 1))
console.log(JSON.stringify({ decision, base: { newMae: scenarios.base.newMae, ref: scenarios.base.reference, refMae: scenarios.base.referenceMae, need: scenarios.base.requiredMae, checks: p } }, null, 1))
