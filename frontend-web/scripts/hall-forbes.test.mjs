import assert from 'node:assert/strict'
import { energyDensity, bodyFatFraction, HALL_UNVERIFIED as H } from '../src/lib/energyCalibration.js'

// Constantes contrastadas con sus publicaciones (ver docs/modelo/VERIFICACION-CONSTANTES.md):
//  - Hall KD et al., Lancet 2011;378:826-37, apéndice web (NIDDK): ρF = 39,5 MJ/kg, ρL = 7,6 MJ/kg,
//    p = C/(C+F) con C = 10,4 kg · ρL/ρF.
//  - Forbes: L = 10,4·ln(F) + 14,2, de modo que dL/dF = 10,4/F.
//  - Deurenberg et al., Br J Nutr 1991;65:105-14: %grasa = 1,20·IMC + 0,23·edad − 10,8·sexo − 5,4 (hombre = 1).
const KCAL = 4.184
assert.ok(Math.abs(H.rhoFKcal * KCAL - 39500) < 1e-6 && Math.abs(H.rhoLKcal * KCAL - 7600) < 1e-6, 'ρF y ρL en kcal/kg equivalen a 39,5 y 7,6 MJ/kg')
assert.equal(H.forbesC0, 10.4)
assert.deepEqual(H.bodyFat, { bmi: 1.2, age: 0.23, male: -10.8, constant: -5.4 })

// La implementación reproduce la partición de Forbes: la fracción del peso que se pierde como masa magra
// sale (10,4/F)/(1 + 10,4/F), y la densidad energética es la inversa de la suma ponderada de 1/ρ.
for (const F of [5, 10, 15, 20, 30, 45, 60]) {
  const C = H.forbesC0 * H.rhoLKcal / H.rhoFKcal, p = C / (C + F)
  const dF = (1 - p) / H.rhoFKcal, dL = p / H.rhoLKcal
  const forbesLean = (10.4 / F) / (1 + 10.4 / F)
  assert.ok(Math.abs(dL / (dF + dL) - forbesLean) < 1e-9, `Fracción magra de Forbes con F = ${F} kg`)
  assert.ok(Math.abs(energyDensity(F) - 1 / (dF + dL)) < 1e-6, `Densidad energética con F = ${F} kg`)
}
// Orden de magnitud: nunca el 7700 fijo, y crece con la masa grasa (más grasa, más energía por kg)
const dens = [10, 20, 30, 45].map((F) => energyDensity(F))
assert.ok(dens.every((d, i) => i === 0 || d > dens[i - 1]) && dens[0] > 5000 && dens.at(-1) < 9441)
assert.ok(!dens.some((d) => Math.abs(d - 7700) < 1e-6))

// Deurenberg: valores calculados a mano
assert.ok(Math.abs(bodyFatFraction({ bmi: 30, age: 30, male: false }) - 0.375) < 1e-12)
assert.ok(Math.abs(bodyFatFraction({ bmi: 27, age: 40, male: true }) - 0.254) < 1e-12)
assert.ok(Math.abs(bodyFatFraction({ bmi: 22, age: 25, male: true }) - (1.2 * 22 + 0.23 * 25 - 10.8 - 5.4) / 100) < 1e-12)
console.log('OK: densidad energética y grasa corporal reproducen Hall 2011, Forbes y Deurenberg 1991.')
