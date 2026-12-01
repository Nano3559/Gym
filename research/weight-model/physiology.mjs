// Fisiología verdadera de los usuarios virtuales: modelo dinámico de balance
// energético con partición de Forbes (estructura de Hall et al. 2011).
//
//   EI − EE = ρ_F·dF/dt + ρ_L·dL/dt          (balance de energía)
//   dF/dt = (1−p)·E/ρ_F ,  dL/dt = p·E/ρ_L ,  p = C/(C+F) ,  C = C₀·ρ_L/ρ_F
//   EE = EE_b + γ_F(F−F₀) + γ_L(L−L₀) + δ(BW−BW₀) + β_TEF(EI−EI_b) + AT
//        + (ejercicio − ejercicio medio) + ruido + η_F·dF/dt + η_L·dL/dt
//   τ_AT·dAT/dt = β_AT(EI−EI_b) − AT
//
// Como EE contiene los costes η·d(tejido)/dt, E = EI − EE se despeja en forma
// cerrada: E = (EI − EE₀)/(1 + η_F(1−p)/ρ_F + η_L·p/ρ_L), con EE₀ = EE sin η.
// Paso diario (Euler). Todas las constantes salen de params.mjs.

import { v, toKcal } from './params.mjs'

export function hallConstants() {
  const rhoF = toKcal(v('rhoF') * 1000)
  const rhoL = toKcal(v('rhoL') * 1000)
  return {
    rhoF, rhoL,
    gammaF: toKcal(v('gammaF')), gammaL: toKcal(v('gammaL')),
    etaF: toKcal(v('etaF')), etaL: toKcal(v('etaL')),
    betaTEF: v('betaTEF'), betaAT: v('betaAT'), tauAT: v('tauAT'),
    C: v('forbesC') * rhoL / rhoF,
  }
}

export const mifflinRest24 = (kg, cm, age, male) => 10 * kg + 6.25 * cm - 5 * age + (male ? 5 : -161)

export function hallStep(state, { EI, exerciseDelta = 0, neat = 0 }, user, k) {
  const BW = state.F + state.L
  const p = k.C / (k.C + state.F)
  const ee0 = user.EEb
    + k.gammaF * (state.F - user.F0) + k.gammaL * (state.L - user.L0)
    + user.delta * (BW - user.BW0)
    + k.betaTEF * (EI - user.EIb) + state.AT
    + exerciseDelta + neat * user.EEb
  const denom = 1 + k.etaF * (1 - p) / k.rhoF + k.etaL * p / k.rhoL
  const E = (EI - ee0) / denom
  const dF = (1 - p) * E / k.rhoF
  const dL = p * E / k.rhoL
  const EE = ee0 + k.etaF * dF + k.etaL * dL
  const AT = state.AT + (k.betaAT * (EI - user.EIb) - state.AT) / k.tauAT
  return { F: state.F + dF, L: state.L + dL, AT, EE, dF, dL, E }
}
