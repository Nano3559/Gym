import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { shiftDay } from '../src/lib/projectionData.js'

const asOf = '2020-03-24', start = shiftDay(asOf, -83)
const weights = Array.from({ length: 84 }, (_, i) => ({ id: `w${i}`, measured_at: `${shiftDay(start, i)}T07:00Z`, weight_kg: 85 - i * 0.04 }))
const rows = weights.map((w, i) => ({ day: w.measured_at.slice(0, 10), eligible: true, balance: -400, intake: 2100, expenditure: 2500, issues: i % 10 === 0 ? ['Alimentación incompleta.'] : [] }))
let logged = true, paused = false, profileOk = true, calls = [], goal = { target_weight_kg: 79 }
const win = (i) => ({ weights: i === 0 ? weights : [], meals: [], sessions: [], annotations: [], statuses: [], estimates: [], profile: profileOk ? { formula_sex: 'female', height_cm: 165 } : null, birthDate: '1985-05-05' })
globalThis.__fcTest = {
  auth: { getUser: async () => ({ data: { user: logged ? { id: 'owner' } : null } }) },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { estimates_paused: paused }, error: null }) }) }) }),
  rpc: async (name, args) => { calls.push({ name, args }); return { data: { asOf, read_at: '2020-03-25T00:00:00Z', goal, windows: [win(0), win(1), win(2)] }, error: null } },
}
globalThis.__fcRows = rows
const base = new URL('../src/', import.meta.url).href
let source = await readFile(new URL('../src/services/forecastService.js', import.meta.url), 'utf8')
source = source.replace("import { supabase } from '../lib/supabase.js'", 'const supabase=globalThis.__fcTest')
  .replace("import { calculatePeriodBalance } from '../lib/balanceData.js'", 'const calculatePeriodBalance=()=>({rows:globalThis.__fcRows})')
for (const m of ['projectionData', 'shadowForecast', 'forecast']) source = source.replace(`'../lib/${m}.js'`, JSON.stringify(`${base}lib/${m}.js`))
source = source.replace("import { prepareShadowForecast, saveShadowForecast } from './shadowService.js'", 'const prepareShadowForecast=(...a)=>globalThis.__fcShadow.prepare(...a),saveShadowForecast=(...a)=>globalThis.__fcShadow.save(...a)')
const svc = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)

// Previsión: datos suficientes
let r = await svc.getExperimentalForecast('UTC')
assert.equal(r.ready, true); assert.equal(r.asOfDay, asOf); assert.equal(r.timezone, 'UTC'); assert.equal(r.readAt, '2020-03-25T00:00:00Z')
assert.deepEqual(r.forecast.horizons.map((h) => h.days), [7, 28, 84]); assert.ok(r.forecast.scenarios.length === 3)
assert.equal(calls.at(-1).name, 'get_projection_data'); assert.deepEqual(calls.at(-1).args, { p_timezone: 'UTC' })
assert.ok(calls.every((c) => c.name === 'get_projection_data'), 'Solo lee: la previsión nunca escribe')
// La meta activa llega al modelo
r = await svc.getExperimentalForecast('UTC'); assert.ok(r.forecast.goal && r.forecast.goal.status)
goal = null; r = await svc.getExperimentalForecast('UTC'); assert.equal(r.forecast.goal, null); goal = { target_weight_kg: 79 }
// Perfil incompleto: no es un error, es «aún no»
profileOk = false; r = await svc.getExperimentalForecast('UTC'); assert.equal(r.ready, false); assert.match(r.forecast.messages[0], /Completa sexo, estatura/); profileOk = true
// Sin días en el corte
globalThis.__fcRows = rows.slice(0, 10); r = await svc.getExperimentalForecast('UTC'); assert.equal(r.ready, false); assert.match(r.forecast.messages[0], /días suficientes/); globalThis.__fcRows = rows
// Pausa y sesión
paused = true; const n = calls.length; await assert.rejects(svc.getExperimentalForecast('UTC'), /Suspendiste/); assert.equal(calls.length, n, 'La pausa no consulta datos'); paused = false
logged = false; await assert.rejects(svc.getExperimentalForecast('UTC'), /Inicia sesión/); logged = true

// Guardado de sombra: un intento por día, sin romper la pantalla
const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
const saved = []; let behaviour = 'ok'
globalThis.__fcShadow = {
  prepare: async () => { if (behaviour === 'paused') throw new Error('Suspendiste las estimaciones en Mi progreso.'); return behaviour === 'not-ready' ? { ready: false, reason: 'Falta algo.' } : { ready: true, record: { version: 'shadow-v1' } } },
  save: async (rec, op) => { if (behaviour === 'wait') throw new Error('Espera siete días entre emisiones'); if (behaviour === 'boom') throw new Error('Fallo de red'); saved.push({ rec, op }); return 'id' },
}
const day = (d) => () => Date.parse(`${d}T10:00:00Z`)
assert.equal(svc.SHADOW_AUTOSAVE, true)
assert.deepEqual(await svc.autoSaveShadow('UTC', { storage, now: day('2020-03-25'), uuid: () => 'op-1' }), { status: 'saved' })
assert.deepEqual(saved, [{ rec: { version: 'shadow-v1' }, op: 'op-1' }])
assert.deepEqual(await svc.autoSaveShadow('UTC', { storage, now: day('2020-03-25') }), { status: 'skipped' }); assert.equal(saved.length, 1, 'Un solo intento por día')
behaviour = 'wait'; assert.deepEqual(await svc.autoSaveShadow('UTC', { storage, now: day('2020-03-26') }), { status: 'waiting' })
behaviour = 'not-ready'; assert.deepEqual(await svc.autoSaveShadow('UTC', { storage, now: day('2020-03-27') }), { status: 'not-ready', reason: 'Falta algo.' })
behaviour = 'paused'; assert.deepEqual(await svc.autoSaveShadow('UTC', { storage, now: day('2020-03-28') }), { status: 'paused' })
behaviour = 'boom'; assert.deepEqual(await svc.autoSaveShadow('UTC', { storage, now: day('2020-03-29') }), { status: 'error', message: 'Fallo de red' })
behaviour = 'ok'; const broken = { getItem: () => { throw new Error('bloqueado') }, setItem: () => { throw new Error('bloqueado') } }
assert.equal((await svc.autoSaveShadow('UTC', { storage: broken, now: day('2020-04-01'), uuid: () => 'op-2' })).status, 'saved', 'Sin almacenamiento se intenta igual')
console.log('OK: servicio de previsión: solo lectura, meta, perfil incompleto, pausa, sesión y guardado de sombra una vez al día.')
