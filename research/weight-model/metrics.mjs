// Métricas de evaluación. Definiciones en docs/modelo/ESPECIFICACION-MODELO.md §6.
import { makeRng } from './prng.mjs'

export const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b), i = Math.floor(s.length / 2)
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2
}
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length

// errors = predicción − resultado (con signo).
export function errorStats(errors) {
  const n = errors.length
  if (!n) return { n: 0, mae: null, rmse: null, bias: null, medianAe: null, p90Ae: null }
  const abs = errors.map(Math.abs).sort((a, b) => a - b)
  return {
    n,
    mae: mean(abs),
    rmse: Math.sqrt(mean(errors.map((e) => e * e))),
    bias: mean(errors),
    medianAe: median(abs),
    p90Ae: abs[Math.min(n - 1, Math.ceil(0.9 * n) - 1)],
  }
}

// Cuantil conforme dividido: orden ceil((n+1)·nivel). Si supera n no hay banda
// finita y se devuelve null (no se inventa cobertura).
export function conformalQuantile(absResiduals, level = 0.9) {
  const n = absResiduals.length
  const order = Math.ceil((n + 1) * level)
  if (order > n) return null
  return [...absResiduals].sort((a, b) => a - b)[order - 1]
}

export function coverage(rows) {
  if (!rows.length) return { n: 0, coverage: null, width: null }
  return {
    n: rows.length,
    coverage: rows.filter((r) => r.y >= r.lo && r.y <= r.hi).length / rows.length,
    width: mean(rows.map((r) => r.hi - r.lo)),
  }
}

// Bootstrap por persona de la diferencia media de errores absolutos.
// pairs: [{ u, d }] con d = |error A| − |error B|. Remuestrea personas, no filas.
export function clusterBootstrapMean(pairs, { reps = 2000, seed = 1 } = {}) {
  if (!pairs.length) return { n: 0, mean: null, lo: null, hi: null, users: 0 }
  const byUser = new Map()
  for (const { u, d } of pairs) {
    const e = byUser.get(u) || { sum: 0, n: 0 }
    e.sum += d; e.n += 1; byUser.set(u, e)
  }
  const groups = [...byUser.values()]
  const rng = makeRng(seed)
  const draws = []
  for (let r = 0; r < reps; r++) {
    let sum = 0, n = 0
    for (let i = 0; i < groups.length; i++) { const g = groups[rng.int(groups.length)]; sum += g.sum; n += g.n }
    draws.push(sum / n)
  }
  draws.sort((a, b) => a - b)
  return {
    n: pairs.length, users: groups.length,
    mean: mean(pairs.map((p) => p.d)),
    lo: draws[Math.floor(0.025 * reps)], hi: draws[Math.min(reps - 1, Math.floor(0.975 * reps))],
  }
}

// Umbrales ya fijados en AGENTE-HITO4.md §4 para adoptar un método semanal.
export const CRITERIA = Object.freeze({
  minGainKg: 0.2, minGainRel: 0.05, maxAbsBiasKg: 0.5, minCoverage: 0.85, nominal: 0.9, maxWidthKg: 4,
})
export const requiredMae = (bestMae) => bestMae - Math.max(CRITERIA.minGainKg, CRITERIA.minGainRel * bestMae)
