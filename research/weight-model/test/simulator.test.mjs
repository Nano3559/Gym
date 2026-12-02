import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { PARAM_LIST, PARAMS, SOURCES, SCENARIOS, verificationSummary, v } from '../params.mjs'
import { hallConstants, hallStep } from '../physiology.mjs'
import { simulateUser, appEnergyTotal, START_DATE } from '../simulator.mjs'
import { estimateEnergy } from '../../../frontend-web/src/lib/energyData.js'

const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) }

test('registro de parámetros: procedencia completa y nada verificado por defecto', () => {
  for (const p of PARAM_LIST) {
    assert.ok(['literatura', 'derivado', 'supuesto'].includes(p.status), p.id)
    if (p.source) assert.ok(SOURCES[p.source], `${p.id}: fuente ${p.source} no existe`)
    if (p.status !== 'supuesto') assert.ok(p.source, `${p.id}: valor de literatura sin fuente`)
    assert.notEqual(p.value, null, p.id)
  }
  assert.equal(verificationSummary().unverified, PARAM_LIST.length)
  assert.ok(Math.abs(PARAMS.rmrSigma.value - 0.0815) < 0.001, 'σ del gasto en reposo derivada de 78 % dentro de ±10 %')
})

test('constantes de Hall tal como se transcribieron', () => {
  const k = hallConstants()
  assert.ok(Math.abs(k.rhoF - 9441) < 1 && Math.abs(k.rhoL - 1816) < 1)
  assert.ok(Math.abs(k.gammaF - 3.11) < 0.01 && Math.abs(k.gammaL - 21.99) < 0.01)
  assert.ok(Math.abs(k.etaF - 179.3) < 0.1 && Math.abs(k.etaL - 229.4) < 0.1)
  assert.ok(Math.abs(k.C - 10.4 * k.rhoL / k.rhoF) < 1e-9)
})

const typicalUser = (pal = 1.55, kg = 80, fatKg = 20) => {
  const rmr = 10 * kg + 6.25 * 175 - 5 * 35 + 5
  const EEb = rmr * pal
  return { EEb, EIb: EEb, F0: fatKg, L0: kg - fatKg, BW0: kg, delta: (0.9 * rmr * pal - rmr) / kg }
}
const run = (user, EI, days) => {
  const k = hallConstants()
  let s = { F: user.F0, L: user.L0, AT: 0 }, series = []
  for (let t = 0; t < days; t++) { s = hallStep(s, { EI: typeof EI === 'function' ? EI(t) : EI }, user, k); series.push(s) }
  return series
}

test('fisiología: sin desbalance el peso no cambia', () => {
  const u = typicalUser()
  const s = run(u, u.EEb, 365).at(-1)
  assert.ok(Math.abs(s.F + s.L - u.BW0) < 1e-6)
})

test('fisiología: el balance de energía se conserva día a día', () => {
  const k = hallConstants(), u = typicalUser()
  let s = { F: u.F0, L: u.L0, AT: 0 }
  for (let t = 0; t < 200; t++) {
    const EI = u.EEb - 600 + 300 * Math.sin(t / 5)
    const n = hallStep(s, { EI, exerciseDelta: 40 }, u, k)
    const stored = k.rhoF * (n.F - s.F) + k.rhoL * (n.L - s.L)
    assert.ok(Math.abs((EI - n.EE) - stored) < 1e-6, `día ${t}`)
    s = n
  }
})

test('fisiología: regla de Hall (≈1 kg por 100 kJ/día permanentes, mitad en ~1 año)', () => {
  // Valores publicados (Hall 2011): ≈1 kg por cada 100 kJ/día, tiempo medio ≈1 año, 95 % a ≈3 años.
  const u = typicalUser()
  const extra = 100 / 4.184 * 4.184 / 4.184 // 100 kJ/día en kcal
  const kcal = 100 * (1 / 4.184)
  const series = run(u, u.EEb + kcal, 365 * 6)
  const gain = (i) => series[i].F + series[i].L - u.BW0
  const eventual = gain(series.length - 1)
  assert.ok(eventual > 0.8 && eventual < 1.25, `cambio eventual ${eventual.toFixed(2)} kg por 100 kJ/día`)
  const half = gain(364) / eventual
  assert.ok(half > 0.35 && half < 0.65, `fracción a 1 año ${half.toFixed(2)}`)
  assert.ok(gain(365 * 3 - 1) / eventual > 0.88, 'a 3 años debería estar cerca del 95 %')
  void extra
})

test('δ por usuario ≈ valor de referencia de Hall para PAL 1,5', () => {
  const u = typicalUser(1.5)
  const kjPerKg = u.delta * 4.184
  assert.ok(Math.abs(kjPerKg - PARAMS.deltaRef.value) / PARAMS.deltaRef.value < 0.25, `δ=${kjPerKg.toFixed(1)} kJ/kg/día`)
})

test('determinismo: misma semilla, mismo usuario; distinto índice o semilla, distinto', () => {
  const a = simulateUser({ seed: 7, scenario: 'base', index: 3 })
  assert.equal(hash(a), hash(simulateUser({ seed: 7, scenario: 'base', index: 3 })))
  assert.notEqual(hash(a), hash(simulateUser({ seed: 7, scenario: 'base', index: 4 })))
  assert.notEqual(hash(a), hash(simulateUser({ seed: 8, scenario: 'base', index: 3 })))
  const order1 = [0, 1, 2].map((i) => hash(simulateUser({ seed: 7, scenario: 'alta', index: i })))
  const order2 = [2, 1, 0].map((i) => hash(simulateUser({ seed: 7, scenario: 'alta', index: i }))).reverse()
  assert.deepEqual(order1, order2)
})

test('la verdad conserva la energía: Σ(EI−EE) = ρ_F·ΔF + ρ_L·ΔL en un usuario simulado', () => {
  const k = hallConstants()
  const u = simulateUser({ seed: 11, scenario: 'base', index: 5 })
  let stored = 0
  for (let i = 0; i < u.day.length; i++) stored += u.EI[i] - u.EE[i]
  const dF = u.F.at(-1) - u.F0, dL = (u.trueWeight.at(-1) - u.F.at(-1)) - (u.BW0 - u.F0)
  assert.ok(Math.abs(stored - (k.rhoF * dF + k.rhoL * dL)) < 1e-3 * Math.max(1, Math.abs(stored)))
})

const population = (scenario, n = 300, seed = 5) => Array.from({ length: n }, (_, i) => simulateUser({ seed, scenario, index: i }))

test('población: sin deriva de ingesta (mantenimiento ≈ 0) y pérdida/ganancia con el signo correcto', () => {
  const users = population('base')
  const change = (goal) => mean(users.filter((u) => u.goal === goal).map((u) => u.trueWeight.at(-1) - u.trueWeight[0]))
  assert.ok(Math.abs(change('maintain')) < 0.8, `mantenimiento ${change('maintain').toFixed(2)} kg`)
  assert.ok(change('lose') < -2 && change('lose') > -8, `pérdida ${change('lose').toFixed(2)} kg`)
  assert.ok(change('gain') > 0.5 && change('gain') < 6, `ganancia ${change('gain').toFixed(2)} kg`)
})

test('ruido de agua: desviación relativa cercana a la reportada (~1 %) y ciclo semanal lunes > viernes', () => {
  const users = population('base')
  const rel = users.flatMap((u) => u.scaleWeight.map((s, i) => (s - u.trueWeight[i]) / u.trueWeight[i]))
  assert.ok(sd(rel) > 0.0075 && sd(rel) < 0.0125, `SD relativa ${(sd(rel) * 100).toFixed(2)} %`)
  const byDow = Array.from({ length: 7 }, () => [])
  for (const u of users) u.scaleWeight.forEach((s, i) => byDow[u.dow[i]].push((s - u.trueWeight[i]) / u.trueWeight[i]))
  const m = byDow.map(mean)
  assert.ok(m[0] > m[4] + 0.0005, 'el lunes debe pesar más que el viernes')
  const quiet = population('aguaBaja', 150), noisy = population('aguaAlta', 150)
  const noise = (us) => sd(us.flatMap((u) => u.scaleWeight.map((s, i) => (s - u.trueWeight[i]) / u.trueWeight[i])))
  assert.ok(noise(quiet) < noise(users.slice(0, 150)) && noise(users.slice(0, 150)) < noise(noisy))
})

test('sesgo de registro: subregistra de media y más con IMC alto; la fórmula de la app sobreestima poco de media', () => {
  const users = population('alta', 400)
  const logged = users.flatMap((u) => u.day.map((_, i) => (u.mealsComplete[i] ? (u.loggedIntake[i] - u.EI[i]) / u.EI[i] : null)).filter((x) => x != null))
  assert.ok(mean(logged) < -0.05 && mean(logged) > -0.25, `sesgo medio ${(mean(logged) * 100).toFixed(1)} %`)
  const biasOf = (us) => mean(us.flatMap((u) => u.day.map((_, i) => (u.mealsComplete[i] ? (u.loggedIntake[i] - u.EI[i]) / u.EI[i] : null)).filter((x) => x != null)))
  assert.ok(biasOf(users.filter((u) => u.bmi >= 32)) < biasOf(users.filter((u) => u.bmi < 25)))
  const app = users.flatMap((u) => u.day.map((_, i) => (u.eligible[i] ? (u.appTotal[i] - u.EE[i]) / u.EE[i] : null)).filter((x) => x != null))
  assert.ok(Math.abs(mean(app)) < 0.06 && sd(app) > 0.05 && sd(app) < 0.2, `error de la fórmula: ${(mean(app) * 100).toFixed(1)} % ± ${(sd(app) * 100).toFixed(1)} %`)
})

test('participación: más participación → más días elegibles; elegible implica pesaje y registro válidos', () => {
  const frac = (sc) => { const us = population(sc, 200); return mean(us.map((u) => u.eligible.filter(Boolean).length / u.day.length)) }
  assert.ok(frac('baja') < frac('base') && frac('base') < frac('alta'))
  for (const u of population('base', 60)) {
    for (let i = 0; i < u.day.length; i++) {
      if (!u.eligible[i]) continue
      assert.ok(u.mealsComplete[i] && Number.isFinite(u.balance[i]) && u.appTotal[i] != null)
    }
    for (let i = 0; i < u.day.length; i++) if (u.observed[i] != null) assert.ok(u.observed[i] > 20 && u.observed[i] < 500)
  }
  assert.equal(Object.keys(SCENARIOS).length, 5)
})

test('la aritmética de gasto del simulador coincide con estimateEnergy() de la aplicación', () => {
  const day = '2026-02-10', end = '2026-02-11T00:00:00Z', now = Date.parse('2026-02-11T12:00:00Z')
  for (const [male, age, height, kg, factor, minutes, code] of [[true, 30, 178, 82.4, 1.6, 55, '02054'], [false, 45, 161, 66.1, 1.4, 40, '17190'], [true, 22, 190, 101.3, 1.8, 75, '01200'], [false, 58, 150, 58, 1.6, 0, '02024']]) {
    const sessions = minutes ? [{ id: 's1', session_status: 'completed', active_sec: minutes * 60, started_at: '2026-02-10T18:00:00Z', completed_at: new Date(Date.parse('2026-02-10T18:00:00Z') + minutes * 60000).toISOString(), duration_sec: minutes * 60, routine_title: 'x' }] : []
    const real = estimateEnergy({
      day, timezone: 'UTC', now, factor, activityComplete: true,
      profile: { formula_sex: male ? 'male' : 'female', height_cm: height, updated_at: '2026-01-01T00:00:00Z' },
      birthDate: `${2026 - age}-01-01`, weight: { weight_kg: kg, measured_at: '2026-02-10T07:30:00Z' },
      sessions, annotations: minutes ? [{ session_id: 's1', activity_code: code }] : [],
    })
    assert.equal(real.total, appEnergyTotal({ kg, height, age, male, factor, sessions: minutes ? [{ minutes, code }] : [] }), JSON.stringify({ male, age, kg, factor, minutes }))
  }
  assert.equal(START_DATE, '2026-01-05')
})

test('el caché de Intl no cambia el resultado de makeProjection', () => {
  const script = `
    const mod = process.argv[1] === 'cache' ? await import(${JSON.stringify(new URL('../fast-intl.mjs', import.meta.url).href)}) : null
    const { makeProjection, shiftDay } = await import(${JSON.stringify(new URL('../../../frontend-web/src/lib/projectionData.js', import.meta.url).href)})
    const asOf = '2026-03-24', start = shiftDay(asOf, -27), now = Date.parse('2026-03-25T12:00:00Z')
    const weights = Array.from({ length: 28 }, (_, i) => ({ id: String(i), measured_at: shiftDay(start, i) + 'T07:30:00Z', weight_kg: 85 - i * 0.05 + (i % 3) * 0.2 }))
    const rows = weights.map((w) => ({ day: w.measured_at.slice(0, 10), eligible: true, balance: -300 }))
    const r = makeProjection({ weights, balance: { rows }, asOf, timezone: 'UTC', now })
    console.log(JSON.stringify({ ready: r.ready, projected: r.projected, slope: r.slope, anchor: r.anchor, low: r.scenarios?.low, high: r.scenarios?.high }))`
  const out = (mode) => execFileSync(process.execPath, ['--input-type=module', '-e', script, mode], { encoding: 'utf8' }).trim()
  const cached = out('cache'), plain = out('plain')
  assert.equal(cached, plain)
  assert.equal(JSON.parse(cached).ready, true)
})

test('el resultado no depende del número de hilos', () => {
  const run = (workers) => {
    const file = fileURLToPath(new URL(`./tmp-w${workers}.json`, import.meta.url))
    execFileSync(process.execPath, [fileURLToPath(new URL('../run-baseline.mjs', import.meta.url)), '--users', '12', '--workers', String(workers), '--out', file], { stdio: 'pipe' })
    return hash(JSON.parse(execFileSync('cat', [file], { encoding: 'utf8' })))
  }
  assert.equal(run(1), run(3))
})

test('constantes expuestas por v() coinciden con el registro', () => {
  assert.equal(v('rhoF'), 39.5)
  assert.equal(v('forbesC'), 10.4)
})
