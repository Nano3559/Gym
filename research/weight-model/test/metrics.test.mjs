import assert from 'node:assert/strict'
import { test } from 'node:test'
import { errorStats, conformalQuantile, coverage, clusterBootstrapMean, requiredMae, CRITERIA, median } from '../metrics.mjs'
import { makeRng, normalCdf, normalQuantile } from '../prng.mjs'

test('errorStats: MAE, RMSE, sesgo con signo', () => {
  const s = errorStats([1, -1, 2, -2])
  assert.equal(s.mae, 1.5); assert.equal(s.bias, 0)
  assert.ok(Math.abs(s.rmse - Math.sqrt(2.5)) < 1e-12)
  assert.equal(errorStats([]).mae, null)
})

test('median', () => { assert.equal(median([3, 1, 2]), 2); assert.equal(median([4, 1, 2, 3]), 2.5) })

test('cuantil conforme: orden ceil((n+1)·nivel) y null si no hay banda finita', () => {
  const r = Array.from({ length: 99 }, (_, i) => i + 1)
  assert.equal(conformalQuantile(r, 0.9), 90)
  assert.equal(conformalQuantile([1, 2, 3], 0.9), null)
})

test('cobertura conforme ≈ nominal con datos intercambiables', () => {
  const rng = makeRng(3)
  const cal = Array.from({ length: 999 }, () => Math.abs(rng.normal()))
  const q = conformalQuantile(cal, 0.9)
  const rows = Array.from({ length: 20000 }, () => ({ y: rng.normal(), lo: -q, hi: q }))
  const c = coverage(rows)
  assert.ok(Math.abs(c.coverage - 0.9) < 0.012, c.coverage)
  assert.ok(Math.abs(c.width - 2 * q) < 1e-12)
})

test('bootstrap por persona: IC contiene la media y se ensancha con pocas personas', () => {
  const rng = makeRng(9)
  const mk = (users) => Array.from({ length: users }, (_, u) => Array.from({ length: 8 }, () => ({ u, d: 0.1 + rng.normal() * 0.5 }))).flat()
  const big = clusterBootstrapMean(mk(300), { reps: 500, seed: 1 }), small = clusterBootstrapMean(mk(20), { reps: 500, seed: 1 })
  assert.ok(big.lo < big.mean && big.mean < big.hi)
  assert.ok(small.hi - small.lo > big.hi - big.lo)
  const fixed = mk(30)
  assert.deepEqual(clusterBootstrapMean(fixed, { reps: 200, seed: 5 }), clusterBootstrapMean(fixed, { reps: 200, seed: 5 }))
})

test('criterio a superar: exige el mayor de 0,2 kg o 5 %', () => {
  assert.equal(CRITERIA.minGainKg, 0.2)
  assert.ok(Math.abs(requiredMae(2) - 1.8) < 1e-12)
  assert.ok(Math.abs(requiredMae(6) - 5.7) < 1e-12)
})

test('prng: normalQuantile invierte normalCdf', () => {
  for (const p of [0.01, 0.2, 0.5, 0.89, 0.99]) assert.ok(Math.abs(normalCdf(normalQuantile(p)) - p) < 1e-6)
})
