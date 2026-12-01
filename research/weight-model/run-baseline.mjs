#!/usr/bin/env node
// Ejecuta la línea base: simula usuarios virtuales, evalúa los métodos y escribe
// results/baseline-v1.json. Reproducible: mismos argumentos, mismo resultado.
//   node research/weight-model/run-baseline.mjs [--users 1500] [--seed 20261126] [--workers 2]
import { Worker } from 'node:worker_threads'
import { writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { SCENARIOS, PARAM_LIST, verificationSummary } from './params.mjs'
import { DEFAULT_DAYS, START_DATE } from './simulator.mjs'
import { aggregate } from './aggregate.mjs'
import { mergeCharacterization } from './characterize.mjs'
import { HORIZONS, METHODS, FIRST_ORIGIN, STEP } from './evaluate.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, x, i, all) => (x.startsWith('--') ? [...acc, [x.slice(2), all[i + 1]]] : acc), []))
const users = Number(args.users ?? 1500), seed = Number(args.seed ?? 20261126), workers = Number(args.workers ?? 2)
const days = Number(args.days ?? DEFAULT_DAYS), outFile = args.out ?? join(here, 'results', 'baseline-v1.json')

function runScenario(scenario) {
  const chunks = Array.from({ length: workers }, (_, w) => Array.from({ length: Math.ceil(users / workers) }, (_, i) => i * workers + w).filter((i) => i < users))
  return Promise.all(chunks.map((indices) => new Promise((resolve, reject) => {
    const worker = new Worker(join(here, 'worker.mjs'), { workerData: { seed, scenario, indices, days } })
    worker.once('message', resolve); worker.once('error', reject)
  })))
}

const started = Date.now()
const result = {
  version: 'baseline-v1', seed, users, days, startDate: START_DATE, horizons: HORIZONS, methods: METHODS,
  origins: { first: FIRST_ORIGIN, stepDays: STEP },
  constants: verificationSummary(), scenarios: {},
}
for (const scenario of Object.keys(SCENARIOS)) {
  const parts = await runScenario(scenario)
  const records = parts.flatMap((p) => p.records).sort((a, b) => a.u - b.u || a.a - b.a || a.h - b.h)
  const reasons = {}
  for (const p of parts) for (const [k, c] of Object.entries(p.reasons)) reasons[k] = (reasons[k] || 0) + c
  result.scenarios[scenario] = {
    label: SCENARIOS[scenario].label, mix: SCENARIOS[scenario].mix,
    simulator: mergeCharacterization(parts.flatMap((p) => p.characterization).sort((a, b) => a.index - b.index).map((x) => x.c)),
    v2NotReadyReasons: Object.fromEntries(Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 8)),
    horizons: aggregate(records, { bootSeed: seed }),
  }
  console.error(`${scenario}: ${records.length} registros, ${((Date.now() - started) / 1000).toFixed(0)} s`)
}
result.paramsHash = createHash('sha256').update(JSON.stringify(PARAM_LIST.map((p) => [p.id, p.value]))).digest('hex').slice(0, 16)
mkdirSync(dirname(outFile), { recursive: true })
const text = JSON.stringify(result, null, 1)
writeFileSync(outFile, text)
console.error(`Escrito ${outFile} (sha256 ${createHash('sha256').update(text).digest('hex').slice(0, 16)}), constantes sin verificar: ${result.constants.unverified}/${result.constants.total}`)
