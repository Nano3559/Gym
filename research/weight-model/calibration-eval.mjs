// Sprint 3: evalúa la calibración individual del gasto y las predicciones desde el día 1.
//   node research/weight-model/calibration-eval.mjs [--users 1000] [--seed 20261126] [--out results/calibration-v1.json]
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { simulateUser } from './simulator.mjs'
import { observedTarget } from './evaluate.mjs'
import { errorStats, conformalQuantile, median } from './metrics.mjs'
import { CALIBRATION_CONFIG, initCalibration, observeExpenditure, reviseCalibration, predictWeight } from '../../frontend-web/src/lib/energyCalibration.js'

const here = dirname(fileURLToPath(import.meta.url))
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []))
const USERS = Number(args.users ?? 1000), SEED = Number(args.seed ?? 20261126)
const outFile = args.out ?? join(here, 'results', 'calibration-v1.json')
const HORIZONS = [7, 28]
const SCENARIOS = ['base', 'baja', 'alta', 'registroExacto']
const VARIANTS = {
  calibrado: CALIBRATION_CONFIG,
  'tope±200': { ...CALIBRATION_CONFIG, maxOffsetKcal: 200 }, // tope absoluto del ajuste anterior
  'sin límite de paso': { ...CALIBRATION_CONFIG, stepKcal: 1e9 },
  'prior de subregistro': { ...CALIBRATION_CONFIG, priorUnderreport: { base: 0.07, perBmi: 0.012, cap: 0.35 } }, // los valores del simulador: optimista
  'prior de subregistro a la mitad': { ...CALIBRATION_CONFIG, priorUnderreport: { base: 0.035, perBmi: 0.006, cap: 0.175 } },
}
const daysOf = (u) => u.day.map((_, t) => ({
  t, weightKg: u.observed[t], mealsComplete: u.mealsComplete[t], loggedKcal: u.loggedIntake[t],
  formulaKcal: u.appTotal[t], formulaComplete: u.eligible[t],
}))
const sum = (xs) => xs.reduce((s, x) => s + x, 0)

// Objetivos de la serie de gasto en la ventana de 28 días que termina en t.
function targets(u, t, w = 28) {
  const from = Math.max(0, t - w + 1)
  let ee = 0, ei = 0, n = 0, logged = 0, nl = 0
  for (let i = from; i <= t; i++) { ee += u.EE[i]; ei += u.EI[i]; n++; if (u.mealsComplete[i]) { logged += u.loggedIntake[i]; nl++ } }
  if (!nl) return null
  const eeTrue = ee / n
  return { eeTrue, eeEff: eeTrue - (ei / n - logged / nl) } // gasto efectivo identificable
}

function runUser(u, cfgName, cfg) {
  const days = daysOf(u)
  const profile = { bmi: u.bmi, age: u.age, male: u.male }
  const firstW = days.find((d) => d.weightKg != null)?.t
  if (firstW == null) return { rev: [], pred: [] }
  let state = null
  const rev = [], pred = []
  const origins = []
  for (let t = firstW; t < u.day.length; t++) if (t - firstW < 14 || (t - firstW) % 7 === 0) origins.push(t)
  for (const t of origins) {
    const upto = days.slice(0, t + 1)
    const formulas = upto.filter((d) => d.formulaKcal != null)
    if (!formulas.length) continue
    const recentF = formulas.slice(-7)
    const formulaNow = recentF.reduce((s, d) => s + d.formulaKcal, 0) / recentF.length
    if (!state) state = initCalibration({ formulaKcal: formulaNow, profile, config: cfg })
    if ((t - firstW) % 7 === 0 || state.revisions === 0) {
      const obs = observeExpenditure({ days: upto, asOf: t, profile, firstT: 0, config: cfg })
      const r = reviseCalibration(state, obs, t, cfg)
      state = r.state
      if (r.due && (t - firstW) % 7 === 0) {
        const tg = targets(u, t)
        if (tg && obs.ok !== undefined) {
          const est = (obs.ok ? obs.formula : formulaNow) + state.offset
          const formulaOnly = obs.ok ? obs.formula : formulaNow
          rev.push({ u: u.index, week: Math.floor((t - firstW) / 7), ok: !!obs.ok, est, formula: formulaOnly, sd: Math.sqrt(state.variance), eeTrue: tg.eeTrue, eeEff: tg.eeEff, revisions: state.revisions })
        }
      }
    }
    for (const h of HORIZONS) {
      if (t + h >= u.day.length) continue
      const yo = observedTarget(u, t, h)
      if (yo == null) continue
      const p = predictWeight({ days: upto, asOf: t, horizon: h, state, profile, formulaKcal: formulaNow, config: cfg })
      if (!p.ready) continue
      // referencia: peso constante con la misma ancla
      pred.push({ u: u.index, h, k: t - firstW, point: p.point, sd: p.sd, anchor: p.anchor, yo, basis: p.basis })
    }
  }
  return { rev, pred }
}

const bucket = (k) => (k < 1 ? 'día 1' : k < 7 ? 'días 2-7' : k < 14 ? 'días 8-14' : k < 35 ? 'semanas 3-5' : k < 84 ? 'semanas 6-12' : 'semana 13 en adelante')
const BUCKETS = ['día 1', 'días 2-7', 'días 8-14', 'semanas 3-5', 'semanas 6-12', 'semana 13 en adelante']

function summarizeRev(rows) {
  const byWeek = {}
  for (const r of rows) (byWeek[r.week] ||= []).push(r)
  const out = {}
  for (const [w, rs] of Object.entries(byWeek)) {
    if (rs.length < 30) continue
    const err = (f, tgt) => errorStats(rs.map((r) => f(r) - r[tgt]))
    out[w] = {
      n: rs.length, observed: rs.filter((r) => r.ok).length / rs.length,
      formulaVsEffective: err((r) => r.formula, 'eeEff'), estVsEffective: err((r) => r.est, 'eeEff'),
      formulaVsTrue: err((r) => r.formula, 'eeTrue'), estVsTrue: err((r) => r.est, 'eeTrue'),
      withinEff150: rs.filter((r) => Math.abs(r.est - r.eeEff) <= 150).length / rs.length,
      withinTrue150: rs.filter((r) => Math.abs(r.est - r.eeTrue) <= 150).length / rs.length,
      formulaWithin150True: rs.filter((r) => Math.abs(r.formula - r.eeTrue) <= 150).length / rs.length,
      posteriorCoverage: rs.filter((r) => Math.abs(r.est - r.eeEff) <= 1.645 * r.sd).length / rs.length,
      meanSd: rs.reduce((s, r) => s + r.sd, 0) / rs.length,
    }
  }
  return out
}

function summarizePred(rows) {
  const out = {}
  for (const h of HORIZONS) {
    const R = rows.filter((r) => r.h === h)
    const cal = R.filter((r) => r.u % 2 === 0), test = R.filter((r) => r.u % 2 === 1)
    const q = conformalQuantile(cal.map((r) => Math.abs(r.point - r.yo) / r.sd), 0.9)
    const per = {}
    for (const b of BUCKETS) {
      const rs = test.filter((r) => bucket(r.k) === b)
      if (rs.length < 30) continue
      const cover = rs.filter((r) => Math.abs(r.point - r.yo) <= q * r.sd).length / rs.length
      per[b] = {
        n: rs.length, users: new Set(rs.map((r) => r.u)).size,
        mae: errorStats(rs.map((r) => r.point - r.yo)).mae, bias: errorStats(rs.map((r) => r.point - r.yo)).bias,
        constantMae: errorStats(rs.map((r) => r.anchor - r.yo)).mae,
        coverage: cover, width: 2 * q * (rs.reduce((s, r) => s + r.sd, 0) / rs.length), medianWidth: 2 * q * median(rs.map((r) => r.sd)),
      }
    }
    out[h] = { q, calibrationRows: cal.length, testRows: test.length, buckets: per }
  }
  return out
}

const result = { version: 'calibration-v1', seed: SEED, users: USERS, config: CALIBRATION_CONFIG, scenarios: {} }
const t0 = Date.now()
for (const scenario of SCENARIOS) {
  const users = Array.from({ length: USERS }, (_, i) => simulateUser({ seed: SEED, scenario, index: i }))
  result.scenarios[scenario] = { variants: {} }
  for (const [name, cfg] of Object.entries(VARIANTS)) {
    if (scenario !== 'base' && scenario !== 'registroExacto' && name !== 'calibrado') continue
    const rev = [], pred = []
    for (const u of users) { const r = runUser(u, name, cfg); rev.push(...r.rev); pred.push(...r.pred) }
    result.scenarios[scenario].variants[name] = { expenditure: summarizeRev(rev), predictions: summarizePred(pred) }
  }
  console.error(`${scenario}: ${((Date.now() - t0) / 1000).toFixed(0)} s`)
}
mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, JSON.stringify(result, null, 1))
console.error(`Escrito ${outFile}`)
