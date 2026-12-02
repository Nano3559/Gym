// Convierte los registros de proyección en las métricas de la línea base.
import { HORIZONS, METHODS } from './evaluate.mjs'
import { errorStats, conformalQuantile, coverage, clusterBootstrapMean, CRITERIA, requiredMae } from './metrics.mjs'

const stat = (rows, name) => errorStats(rows.map((r) => r.m[name][0] - r.yo))
const abs = (r, name) => Math.abs(r.m[name][0] - r.yo)

export function aggregate(records, { bootSeed = 7, bootReps = 2000 } = {}) {
  const out = {}
  for (const h of HORIZONS) {
    const R = records.filter((r) => r.h === h)
    const methods = {}
    for (const name of METHODS) {
      const emitted = R.filter((r) => r.m[name])
      const evaluable = emitted.filter((r) => r.yo != null)
      methods[name] = {
        emitted: emitted.length, emissionRate: emitted.length / R.length, evaluable: evaluable.length,
        vsObserved: stat(evaluable, name),
        vsTruth: errorStats(emitted.map((r) => r.m[name][0] - r.yt)),
      }
    }

    // Conjunto común: instantes en que v2 y la constante emiten y el resultado es observable.
    const C = R.filter((r) => r.m['observed-weekly-v2'] && r.m['constant-anchor'] && r.yo != null)
    const common = { n: C.length, users: new Set(C.map((r) => r.u)).size, methods: {} }
    for (const name of METHODS) {
      const rows = C.filter((r) => r.m[name])
      common.methods[name] = { n: rows.length, vsObserved: stat(rows, name) }
    }
    const pair = (a, b) => clusterBootstrapMean(C.filter((r) => r.m[a] && r.m[b]).map((r) => ({ u: r.u, d: abs(r, a) - abs(r, b) })), { reps: bootReps, seed: bootSeed })
    common.v2MinusConstantMae = pair('observed-weekly-v2', 'constant-anchor')

    const bestName = common.methods['observed-weekly-v2'].vsObserved.mae <= common.methods['constant-anchor'].vsObserved.mae ? 'observed-weekly-v2' : 'constant-anchor'
    const bestMae = common.methods[bestName].vsObserved.mae
    const toBeat = { reference: bestName, referenceMae: bestMae, requiredMae: requiredMae(bestMae),
      requiredGainKg: bestMae - requiredMae(bestMae), floorMae: common.methods.oracle.vsObserved.mae }
    toBeat.reachable = toBeat.requiredMae > toBeat.floorMae

    // Conjunto amplio: todo instante con ancla de peso (≥3 pesajes en 7 días) y resultado observable.
    // Es el universo que enfrentaría un modelo nuevo que emita donde hay ancla; v2 casi no emite aquí.
    const W = R.filter((r) => r.m['constant-anchor'] && r.yo != null)
    const wide = { n: W.length, users: new Set(W.map((r) => r.u)).size, methods: {} }
    for (const name of METHODS) {
      const rows = W.filter((r) => r.m[name])
      wide.methods[name] = { n: rows.length, vsObserved: rows.length ? stat(rows, name) : null }
    }
    const widePair = (a) => clusterBootstrapMean(W.filter((r) => r.m[a]).map((r) => ({ u: r.u, d: abs(r, a) - abs(r, 'constant-anchor') })), { reps: bootReps, seed: bootSeed })
    wide.balance7700MinusConstantMae = widePair('balance-7700')
    wide.constantLastMinusConstantMae = widePair('constant-last')
    const wideOracle = W.filter((r) => r.m.oracle)
    wide.floorMae = stat(wideOracle, 'oracle').mae
    wide.toBeat = { reference: 'constant-anchor', referenceMae: wide.methods['constant-anchor'].vsObserved.mae }
    wide.toBeat.requiredMae = requiredMae(wide.toBeat.referenceMae)
    wide.toBeat.requiredGainKg = wide.toBeat.referenceMae - wide.toBeat.requiredMae
    wide.toBeat.floorMae = wide.floorMae
    wide.toBeat.reachable = wide.toBeat.requiredMae > wide.floorMae

    // Intervalos: calibración = personas pares, prueba = impares.
    const intervals = {}
    for (const name of ['constant-anchor', 'observed-weekly-v2']) {
      const cal = R.filter((r) => r.u % 2 === 0 && r.m[name] && r.yo != null)
      const test = R.filter((r) => r.u % 2 === 1 && r.m[name] && r.yo != null)
      const q = conformalQuantile(cal.map((r) => abs(r, name)), CRITERIA.nominal)
      intervals[name] = {
        calibrationRows: cal.length, testRows: test.length, conformalHalfWidth: q,
        conformal: q == null ? null : coverage(test.map((r) => ({ y: r.yo, lo: r.m[name][0] - q, hi: r.m[name][0] + q }))),
        native: name === 'observed-weekly-v2' ? coverage(test.map((r) => ({ y: r.yo, lo: r.m[name][1], hi: r.m[name][2] }))) : null,
      }
    }

    const strata = {}
    for (const key of ['goal', 'arch']) {
      for (const value of [...new Set(R.map((r) => r[key]))]) {
        const rows = R.filter((r) => r[key] === value)
        const own = rows.filter((r) => r.m['constant-anchor'] && r.yo != null)
        const both = C.filter((r) => r[key] === value)
        strata[`${key}:${value}`] = {
          origins: rows.length,
          constantEmission: rows.filter((r) => r.m['constant-anchor']).length / rows.length,
          v2Emission: rows.filter((r) => r.m['observed-weekly-v2']).length / rows.length,
          constantMae: own.length ? stat(own, 'constant-anchor').mae : null,
          commonN: both.length,
          commonConstantMae: both.length ? stat(both, 'constant-anchor').mae : null,
          commonV2Mae: both.length ? stat(both, 'observed-weekly-v2').mae : null,
        }
      }
    }
    out[h] = { origins: R.length, methods, wide, common, toBeat, intervals, strata }
  }
  return out
}
