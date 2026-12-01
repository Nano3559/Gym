// Generador pseudoaleatorio con semilla (mulberry32). Cada usuario virtual usa
// su propio flujo derivado de (semilla, escenario, índice): los resultados no
// dependen del orden ni del número de hilos con que se ejecute la simulación.

export function hashSeed(...parts) {
  let h = 0x811c9dc5
  for (const ch of parts.join('|')) {
    h ^= ch.codePointAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

export function makeRng(seed) {
  let a = seed >>> 0
  let spare = null
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const rng = {
    next,
    uniform: (lo = 0, hi = 1) => lo + (hi - lo) * next(),
    int: (n) => Math.floor(next() * n),
    bernoulli: (p) => next() < p,
    normal(mean = 0, sd = 1) {
      if (spare !== null) { const v = spare; spare = null; return mean + sd * v }
      let u = 0
      while (u === 0) u = next()
      const r = Math.sqrt(-2 * Math.log(u)), th = 2 * Math.PI * next()
      spare = r * Math.sin(th)
      return mean + sd * r * Math.cos(th)
    },
    // exp(N(0, sigma)) con media 1 (corrige el sesgo del lognormal).
    lognormalMean1(sigma) { return Math.exp(rng.normal(0, sigma) - sigma * sigma / 2) },
    weighted(items, weights) {
      const total = weights.reduce((s, w) => s + w, 0)
      let x = next() * total
      for (let i = 0; i < items.length; i++) { x -= weights[i]; if (x < 0) return items[i] }
      return items.at(-1)
    },
  }
  return rng
}

export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
export const sigmoid = (x) => 1 / (1 + Math.exp(-x))
export const logit = (p) => Math.log(p / (1 - p))

// Φ(z) con la aproximación 7.1.26 de Abramowitz y Stegun (error < 1,5e-7).
export function normalCdf(z) {
  const x = Math.abs(z) / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * x)
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y)
}

export function normalQuantile(p) {
  let lo = -10, hi = 10
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (normalCdf(mid) < p) lo = mid; else hi = mid }
  return (lo + hi) / 2
}
