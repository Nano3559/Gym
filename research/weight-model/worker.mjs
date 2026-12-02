import { parentPort, workerData } from 'node:worker_threads'
import { simulateUser } from './simulator.mjs'
import { evaluateUser } from './evaluate.mjs'
import { characterize } from './characterize.mjs'

const { seed, scenario, indices, days } = workerData
const records = [], reasons = {}, characterization = []
for (const index of indices) {
  const user = simulateUser({ seed, scenario, index, days })
  const result = evaluateUser(user)
  records.push(...result.records)
  for (const [k, c] of Object.entries(result.reasons)) reasons[k] = (reasons[k] || 0) + c
  characterization.push({ index, c: characterize(user) })
}
parentPort.postMessage({ records, reasons, characterization })
