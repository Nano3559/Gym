// Sprint 5: recuperación de parámetros en el simulador bajo distintos niveles de ruido.
// Se comparan las estimaciones del método con lo que el simulador SABE: pendiente verdadera, ruido de agua,
// gasto efectivo identificable y sus dos componentes (error de la fórmula y subregistro).
//   node research/weight-model/recovery-eval.mjs [--users 1000] [--seed 20261126]
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { simulateUser } from './simulator.mjs'
import { CALIBRATION_CONFIG, initCalibration, observeExpenditure, reviseCalibration, fitTrend } from '../../frontend-web/src/lib/energyCalibration.js'

const here = dirname(fileURLToPath(import.meta.url))
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []))
const USERS = Number(args.users ?? 1000), SEED = Number(args.seed ?? 20261126)
const outFile = args.out ?? join(here, 'results', 'recovery-v1.json')
const LEVELS = [
  ['aguaBaja', 'Agua ×0,5'], ['base', 'Agua ×1 (base)'], ['aguaAlta', 'Agua ×1,5'], ['agua2', 'Agua ×2'], ['agua3', 'Agua ×3'],
  ['registroExacto', 'Registro exacto'], ['subregistroX2', 'Subregistro ×2'],
]
const CHECK_WEEKS = [12, 24]
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) }
const corr = (a, b) => { const ma = mean(a), mb = mean(b); let n = 0, da = 0, db = 0; for (let i = 0; i < a.length; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2 } return n / Math.sqrt(da * db) }
const slopeOf = (y, x) => { const mx = mean(x), my = mean(y); let n = 0, d = 0; for (let i = 0; i < x.length; i++) { n += (x[i] - mx) * (y[i] - my); d += (x[i] - mx) ** 2 } return n / d }
const rmse = (xs) => Math.sqrt(mean(xs.map((x) => x * x)))

function recoverUser(u, cfg) {
  const days = u.day.map((_, t) => ({ t, weightKg: u.observed[t], mealsComplete: u.mealsComplete[t], loggedKcal: u.loggedIntake[t], formulaKcal: u.appTotal[t], formulaComplete: u.eligible[t] }))
  const profile = { bmi: u.bmi, age: u.age, male: u.male }
  const firstW = days.find((d) => d.weightKg != null)?.t
  if (firstW == null) return []
  const out = []
  let state = null
  for (let t = firstW; t < u.day.length; t++) {
    const k = t - firstW
    if (k % 7 !== 0) continue
    const upto = days.slice(0, t + 1)
    const recent = upto.filter((d) => d.formulaKcal != null).slice(-7)
    if (!recent.length) continue
    const formulaNow = mean(recent.map((d) => d.formulaKcal))
    if (!state) state = initCalibration({ formulaKcal: formulaNow, profile, config: cfg })
    const obs = observeExpenditure({ days: upto, asOf: t, profile, firstT: 0, config: cfg })
    state = reviseCalibration(state, obs, t, cfg).state
    const week = k / 7
    if (!CHECK_WEEKS.includes(week)) continue
    // objetivos verdaderos de la ventana de 28 días
    const from = Math.max(0, t - 27)
    let ee = 0, ei = 0, n = 0, lg = 0, nl = 0
    for (let i = from; i <= t; i++) { ee += u.EE[i]; ei += u.EI[i]; n++; if (u.mealsComplete[i]) { lg += u.loggedIntake[i]; nl++ } }
    if (!nl) continue
    const eeTrue = ee / n, underComp = -(ei / n - lg / nl), eeEff = eeTrue + underComp
    const formulaWin = obs.ok ? obs.formula : formulaNow
    const row = { week, observed: !!obs.ok, estOffset: state.offset, est: formulaWin + state.offset, eeEff, eeTrue, sd: Math.sqrt(state.variance), formulaErr: eeTrue - formulaWin, underComp, offsetTarget: eeEff - formulaWin }
    if (obs.ok) {
      const pts = []
      for (let i = from; i <= t; i++) if (u.observed[i] != null) pts.push({ t: i, kg: u.observed[i] })
      const fit = fitTrend(pts)
      const tt = [], tw = []
      for (let i = from; i <= t; i++) { tt.push(i); tw.push(u.trueWeight[i]) }
      const noise = pts.map((p) => p.kg - u.trueWeight[p.t])
      Object.assign(row, { slopeEst: fit.slope, slopeTrue: slopeOf(tw, tt), sigmaEst: fit.sigma, sigmaTrue: sd(noise), slopeSd: Math.sqrt(fit.varSlope) })
    }
    out.push(row)
  }
  return out
}

const result = { version: 'recovery-v1', seed: SEED, users: USERS, levels: {} }
for (const [scenario, label] of LEVELS) {
  const rows = []
  for (let i = 0; i < USERS; i++) rows.push(...recoverUser(simulateUser({ seed: SEED, scenario, index: i }), CALIBRATION_CONFIG))
  const byWeek = {}
  for (const week of CHECK_WEEKS) {
    const R = rows.filter((r) => r.week === week)
    const O = R.filter((r) => r.observed)
    if (O.length < 30) continue
    const e = (f, g) => O.map((r) => f(r) - g(r))
    byWeek[week] = {
      users: R.length, withObservation: O.length / R.length,
      // pendiente y ruido del peso
      slopeRmse: rmse(e((r) => r.slopeEst, (r) => r.slopeTrue)), slopeTrueSd: sd(O.map((r) => r.slopeTrue)), slopeCorr: corr(O.map((r) => r.slopeEst), O.map((r) => r.slopeTrue)),
      slopeCoverage90: O.filter((r) => Math.abs(r.slopeEst - r.slopeTrue) <= 1.645 * r.slopeSd).length / O.length,
      sigmaRatio: mean(O.map((r) => r.sigmaEst)) / mean(O.map((r) => r.sigmaTrue)), sigmaCorr: corr(O.map((r) => r.sigmaEst), O.map((r) => r.sigmaTrue)),
      // gasto efectivo
      eeEffBias: mean(R.map((r) => r.est - r.eeEff)), eeEffMae: mean(R.map((r) => Math.abs(r.est - r.eeEff))), eeEffRmse: rmse(R.map((r) => r.est - r.eeEff)),
      formulaMae: mean(R.map((r) => Math.abs(r.est - r.estOffset - r.eeEff))),
      eeTrueMae: mean(R.map((r) => Math.abs(r.est - r.eeTrue))), eeTrueBias: mean(R.map((r) => r.est - r.eeTrue)),
      within150Eff: R.filter((r) => Math.abs(r.est - r.eeEff) <= 150).length / R.length,
      posteriorCoverage90: R.filter((r) => Math.abs(r.est - r.eeEff) <= 1.645 * r.sd).length / R.length, meanPosteriorSd: mean(R.map((r) => r.sd)),
      // atenuación: pendiente de regresión del desfase estimado sobre el desfase identificable (1 = recuperación sin atenuar)
      offsetAttenuation: slopeOf(R.map((r) => r.estOffset), R.map((r) => r.offsetTarget)), offsetCorr: corr(R.map((r) => r.estOffset), R.map((r) => r.offsetTarget)),
      // identificabilidad: el desfase estimado sigue a la SUMA de componentes, no a cada uno por separado
      corrWithFormulaError: corr(R.map((r) => r.estOffset), R.map((r) => r.formulaErr)), corrWithUnderreport: corr(R.map((r) => r.estOffset), R.map((r) => r.underComp)),
      corrWithSum: corr(R.map((r) => r.estOffset), R.map((r) => r.formulaErr + r.underComp)),
      corrComponents: corr(R.map((r) => r.formulaErr), R.map((r) => r.underComp)),
    }
  }
  result.levels[scenario] = { label, byWeek }
  console.error(`${scenario} listo`)
}
mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, JSON.stringify(result, null, 1))
