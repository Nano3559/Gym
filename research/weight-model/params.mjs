// Registro único de constantes y supuestos del modelo y del simulador.
// Cada entrada declara su procedencia:
//   literatura  valor tomado de una publicación (hay que verificarlo)
//   derivado    calculado a partir de un valor de la literatura (se indica cómo)
//   supuesto    decisión de ingeniería sin respaldo directo: calibrar con datos reales
// `verified` es false hasta que una persona contraste el valor con la fuente.
// Nada de lo que tenga verified=false debe pasar a producción; el simulador sí
// puede usarlo, y cada resultado declara cuántas constantes siguen sin verificar.

import { normalQuantile } from './prng.mjs'

export const KCAL_PER_KJ = 1 / 4.184

export const SOURCES = {
  hall2011: { cite: 'Hall KD, Sacks G, Chandramohan D, Chow CC, Wang YC, Gortmaker SL, Swinburn BA. Quantification of the effect of energy imbalance on bodyweight. Lancet 2011;378(9793). DOI 10.1016/S0140-6736(11)60812-X. PMID 21872751', url: 'https://pubmed.ncbi.nlm.nih.gov/21872751/', access: 'Resumen y artículo en PMC leídos por Claude; páginas no confirmadas.' },
  hall2011app: { cite: 'Hall et al. 2011, apéndice web (parámetros del modelo).', url: 'https://www.niddk.nih.gov/-/media/Files/BWP/Hall_Lancet_Web_Appendix.pdf', access: 'Los valores se leyeron en el texto extraído del PDF; los cuerpos de las ecuaciones (EE, δ, K) NO se pudieron leer: la estructura de esas ecuaciones debe verificarse contra el original.' },
  forbes1987: { cite: 'Forbes GB. Lean body mass-body fat interrelationships in humans. Nutr Rev 1987;45(8):225-231.', url: null, access: 'Cita de memoria; no se accedió al artículo. El valor 10,4 kg se leyó en el apéndice de Hall como «parámetro de Forbes».' },
  mifflin1990: { cite: 'Mifflin MD, St Jeor ST, Hill LA, Scott BJ, Daugherty SA, Koh YO. A new predictive equation for resting energy expenditure in healthy individuals. Am J Clin Nutr 1990;51(2):241-247.', url: null, access: 'Cita de memoria. La ecuación es la que ya usa la aplicación (energyData.js).' },
  frankenfield2003: { cite: 'Frankenfield DC et al. Validation of several established equations for resting metabolic rate in obese and nonobese people. J Am Diet Assoc 2003;103(9):1152-1159. DOI 10.1016/s0002-8223(03)00982-9', url: 'https://pubmed.ncbi.nlm.nih.gov/12963943/', access: 'Resumen leído: 130 adultos, IMC 18,8-96,8; Mifflin fuera de ±10 % en el 22 %. Autores no confirmados en el texto leído.' },
  hilldavies2001: { cite: 'Hill RJ, Davies PSW. The validity of self-reported energy intake as determined using the doubly labelled water technique. Br J Nutr 2001;85:415-430. DOI 10.1079/BJN2000281', url: 'https://pubmed.ncbi.nlm.nih.gov/11348556/', access: 'Resumen y tablas leídos (los signos negativos salieron corruptos en la extracción; rangos aproximados).' },
  turicchi2020: { cite: 'Turicchi J, O\'Driscoll R, Horgan G, Duarte C, Palmeira AL, Larsen SC, Heitmann BL, Stubbs J. Weekly, seasonal and holiday body weight fluctuation patterns among individuals engaged in a European multi-centre behavioural weight loss maintenance intervention. PLOS ONE 2020;15(4):e0232152. DOI 10.1371/journal.pone.0232152', url: 'https://eprints.whiterose.ac.uk/id/eprint/162249/7/journal.pone.0232152.pdf', access: 'Leído por Claude: fluctuación semanal ≈0,35 % del peso; desviación del peso sin tendencia ≈1,0-1,2 %; máximo cerca del lunes, mínimo el viernes.' },
  orsama2014: { cite: 'Weight rhythms: weight increases during weekends and decreases during weekdays. Obes Facts, enero 2014.', url: 'https://doaj.org/article/dfacb22f12a749e287f852dab247d361', access: 'Solo se leyó el resumen (80 adultos, 4 657 pesajes); autores y cifra no confirmados.' },
  deurenberg1991: { cite: 'Deurenberg P, Weststrate JA, Seidell JC. Body mass index as a measure of body fatness: age- and sex-specific prediction formulas. Br J Nutr 1991;65:105-114.', url: null, access: 'Cita y fórmula de memoria; sin verificar. Solo inicializa la composición corporal de los usuarios virtuales.' },
  compendium: { cite: 'Compendium of Physical Activities (METs listados en energyData.js).', url: 'https://pacompendium.com/', access: 'Ya usado por la aplicación.' },
}

const P = (id, symbol, value, unit, group, status, source, note) =>
  ({ id, symbol, value, unit, group, status, source, note, verified: false })

export const PARAM_LIST = [
  // ---- Modelo fisiológico (Hall 2011 + Forbes) ----
  P('rhoF', 'ρ_F', 39.5, 'MJ/kg', 'hall', 'literatura', 'hall2011app', 'Energía por kg de masa grasa que se gana o pierde.'),
  P('rhoL', 'ρ_L', 7.6, 'MJ/kg', 'hall', 'literatura', 'hall2011app', 'Energía por kg de masa magra que se gana o pierde.'),
  P('gammaF', 'γ_F', 13, 'kJ/kg/día', 'hall', 'literatura', 'hall2011app', 'Efecto de la masa grasa en el gasto en reposo.'),
  P('gammaL', 'γ_L', 92, 'kJ/kg/día', 'hall', 'literatura', 'hall2011app', 'Efecto de la masa magra en el gasto en reposo.'),
  P('etaF', 'η_F', 750, 'kJ/kg', 'hall', 'literatura', 'hall2011app', 'Coste bioquímico de sintetizar o degradar grasa.'),
  P('etaL', 'η_L', 960, 'kJ/kg', 'hall', 'literatura', 'hall2011app', 'Coste bioquímico de sintetizar o degradar masa magra.'),
  P('betaTEF', 'β_TEF', 0.1, 'sin unidad', 'hall', 'literatura', 'hall2011app', 'Efecto térmico de la ingesta (≈10 %).'),
  P('betaAT', 'β_AT', 0.14, 'sin unidad', 'hall', 'literatura', 'hall2011app', 'Termogénesis adaptativa por cambio de ingesta.'),
  P('tauAT', 'τ_AT', 14, 'días', 'hall', 'literatura', 'hall2011app', 'Escala de tiempo de la termogénesis adaptativa.'),
  P('deltaRef', 'δ_ref', 30, 'kJ/kg/día', 'hall', 'literatura', 'hall2011app', 'Solo de referencia: valor para PAL 1,5 sedentario. El simulador calcula δ por usuario (prueba: δ(PAL 1,5) ≈ δ_ref).'),
  P('forbesC', 'C₀', 10.4, 'kg', 'hall', 'literatura', 'forbes1987', 'Parámetro de Forbes. Partición p = C/(C+F) con C = C₀·ρ_L/ρ_F (según el apéndice de Hall).'),
  // ---- Gasto: error de la fórmula que usa la app ----
  P('mifflinWithin', 'f₁₀', 0.78, 'fracción', 'gasto', 'literatura', 'frankenfield2003', 'Fracción de adultos con Mifflin dentro de ±10 % del gasto en reposo medido.'),
  P('mifflinBand', 'b', 0.10, 'fracción', 'gasto', 'literatura', 'frankenfield2003', 'Semiancho de la banda del criterio anterior.'),
  P('rmrSigma', 'σ_RMR', null, 'fracción', 'gasto', 'derivado', 'frankenfield2003', 'Desviación del error relativo del gasto en reposo, suponiendo error normal de media 0 con P(|e|<b)=f₁₀: σ = b / Φ⁻¹((1+f₁₀)/2).'),
  P('palMean', 'PAL', 1.55, 'sin unidad', 'gasto', 'supuesto', null, 'Factor de actividad cotidiana real (sin entrenar), media.'),
  P('palSd', 'σ_PAL', 0.12, 'sin unidad', 'gasto', 'supuesto', null, 'Dispersión entre personas del factor de actividad real.'),
  P('factorMisreport', 'q_f', 0.25, 'prob.', 'gasto', 'supuesto', null, 'Probabilidad de declarar una categoría (1,4/1,6/1,8) adyacente a la más cercana al valor real.'),
  P('neatAr', 'φ_N', 0.3, 'sin unidad', 'gasto', 'supuesto', null, 'Autocorrelación diaria de la variación no explicada del gasto.'),
  P('neatSd', 'σ_N', 0.05, 'fracción', 'gasto', 'supuesto', null, 'Desviación diaria de esa variación (fracción del gasto basal).'),
  P('metSigmaUser', 'σ_MET,u', 0.15, 'log', 'gasto', 'supuesto', null, 'Dispersión entre personas del MET real frente al MET listado de su categoría.'),
  P('metSigmaSession', 'σ_MET,s', 0.2, 'log', 'gasto', 'supuesto', null, 'Dispersión entre sesiones del MET real.'),
  // ---- Ingesta real ----
  P('dayIntakeSd', 'σ_EI', 0.15, 'fracción', 'ingesta', 'supuesto', null, 'Variabilidad diaria de la ingesta real (lognormal).'),
  P('weekendBoost', 'w_fin', 0.06, 'fracción', 'ingesta', 'supuesto', null, 'Aumento medio de ingesta en sábado y domingo (varía por persona, σ=0,05).'),
  P('bingeProb', 'p_exc', 0.03, 'prob./día', 'ingesta', 'supuesto', null, 'Probabilidad diaria de un día de exceso (ingesta ×1,4 a ×1,8).'),
  P('deficitLose', 'd_perder', [0.10, 0.30], 'fracción de EE_b', 'ingesta', 'supuesto', null, 'Déficit planificado (uniforme) de quienes quieren perder.'),
  P('surplusGain', 'd_ganar', [0.05, 0.15], 'fracción de EE_b', 'ingesta', 'supuesto', null, 'Superávit planificado (uniforme) de quienes quieren ganar.'),
  P('goalMix', 'mezcla', { lose: 0.6, maintain: 0.25, gain: 0.15 }, 'prob.', 'ingesta', 'supuesto', null, 'Objetivo de la población virtual.'),
  P('complianceDecay', 'τ_cumpl', [60, 400], 'días', 'ingesta', 'supuesto', null, 'Con el tiempo el plan se cumple menos: constante de decaimiento (uniforme).'),
  // ---- Agua y medición del peso ----
  P('waterWeeklyAmp', 'A_sem', 0.0035, 'fracción del peso', 'agua', 'supuesto', 'turicchi2020', 'Amplitud del ciclo semanal (máximo el lunes, mínimo el viernes). El 0,35 % es la fluctuación semanal reportada; cómo se define allí no está confirmado.'),
  P('waterArPhi', 'φ_w', 0.5, 'sin unidad', 'agua', 'supuesto', null, 'Autocorrelación diaria del agua corporal.'),
  P('waterArSd', 'σ_w', 0.008, 'fracción del peso', 'agua', 'supuesto', 'turicchi2020', 'Desviación estacionaria del componente AR(1). Se ajustó para que la desviación total sin tendencia quede cerca del 1,0 % reportado.'),
  P('waterIntakeCoupling', 'κ', 1.5, 'kg por 100 % de desvío', 'agua', 'supuesto', null, 'Agua retenida el día siguiente a una ingesta distinta de la habitual (glucógeno y sodio).'),
  P('spikeProb', 'p_pico', 0.02, 'prob./día', 'agua', 'supuesto', null, 'Probabilidad diaria de un pico de retención (viaje, comida salada, enfermedad).'),
  P('spikeKg', 'A_pico', [0.6, 1.8], 'kg (a 80 kg)', 'agua', 'supuesto', null, 'Magnitud del pico (uniforme), escala con el peso; decae ×0,55 por día.'),
  P('scaleSd', 'σ_bás', 0.1, 'kg', 'agua', 'supuesto', null, 'Error de la báscula; la lectura se redondea a 0,1 kg.'),
  // ---- Registro (adherencia y sesgo) ----
  P('archetypes', 'arquetipos', {
    constante: { pLog: [0.88, 0.98], pWeigh: [0.70, 0.95], lapse: 0.25, dropout: 0.3 },
    regular: { pLog: [0.50, 0.80], pWeigh: [0.35, 0.70], lapse: 1, dropout: 1 },
    esporadico: { pLog: [0.10, 0.40], pWeigh: [0.10, 0.35], lapse: 1.5, dropout: 1.5 },
  }, 'prob. diaria (uniforme)', 'registro', 'supuesto', null, 'Cada persona es de un arquetipo; su probabilidad diaria de registro completo y de pesaje sale de estos rangos (uniforme) y las pausas y el abandono se multiplican por `lapse` y `dropout`. La mezcla de arquetipos (por escenario) es lo menos conocido: calibrar con los registros reales.'),
  P('streakiness', 'ρ_r', 0.6, 'autocorrelación', 'registro', 'supuesto', null, 'Persistencia de rachas de registro y pesaje (cadena de Markov).'),
  P('lapseProb', 'p_lapso', 0.01, 'prob./día', 'registro', 'supuesto', null, 'Probabilidad diaria de iniciar una pausa (5 a 21 días) sin registrar comidas.'),
  P('dropoutHazard', 'h_aband', 0.0015, '1/día', 'registro', 'supuesto', null, 'Riesgo diario de abandono definitivo (≈23 % a 28 semanas).'),
  P('activityComplete', 'p_act', [0.85, 0.14], 'base, pendiente', 'registro', 'supuesto', null, 'Probabilidad de marcar la actividad completa en un día con alimentación completa: base + pendiente × (prob. de registro de la persona).'),
  P('avoidWeighing', 'a_pes', 0.6, 'logit por desvío', 'registro', 'supuesto', null, 'Pesaje selectivo: menor probabilidad de pesarse cuando el agua está alta.'),
  P('skipHighLog', 'a_reg', 0.7, 'factor', 'registro', 'supuesto', null, 'Probabilidad relativa de registrar un día completo cuando la ingesta fue >125 % de la habitual.'),
  P('underReportBase', 'u₀', 0.07, 'fracción', 'registro', 'supuesto', 'hilldavies2001', 'Subregistro medio con IMC ≤22. Rango de adultos en la revisión: ≈1-27 %.'),
  P('underReportPerBmi', 'u₁', 0.012, 'fracción/IMC', 'registro', 'supuesto', 'hilldavies2001', 'Aumento del subregistro medio por punto de IMC sobre 22 (IMC 38 ≈ 26 %; obesidad en la revisión: ≈19-59 %).'),
  P('underReportCap', 'u_max', 0.35, 'fracción', 'registro', 'supuesto', null, 'Tope del subregistro medio.'),
  P('underReportSdUser', 'σ_u', 0.08, 'fracción', 'registro', 'supuesto', null, 'Dispersión entre personas del subregistro.'),
  P('portionNoiseSd', 'σ_por', 0.15, 'fracción', 'registro', 'supuesto', null, 'Error de porciones por día (lognormal).'),
  P('highDayOmission', 'o_exc', 0.08, 'fracción', 'registro', 'supuesto', null, 'Omisión adicional en días de ingesta alta.'),
  // ---- Composición inicial ----
  P('bodyFatBmiFormula', 'BF%', [1.20, 0.23, -10.8, -5.4], 'coef. IMC, edad, varón, const.', 'poblacion', 'supuesto', 'deurenberg1991', 'BF% = 1,20·IMC + 0,23·edad − 10,8·varón − 5,4 (+ ruido N(0, 3,5)). Fórmula de memoria, sin verificar.'),
  P('bmiMean', 'IMC', [27.5, 4.8, 19, 42], 'media, sd, mín., máx.', 'poblacion', 'supuesto', null, 'Distribución del IMC inicial.'),
]

// Engagement: media aproximada de la frecuencia de pesaje y de registro
// completo en cada escenario. Es la parte menos conocida: debe calibrarse con
// los registros reales de la aplicación antes de interpretar tasas de emisión.
// Participación: mezcla de arquetipos por escenario. Es la parte menos conocida:
// debe calibrarse con los registros reales antes de interpretar tasas de emisión.
export const SCENARIOS = {
  baja: { label: 'Participación baja', mix: { constante: 0.08, regular: 0.32, esporadico: 0.60 } },
  base: { label: 'Participación base', mix: { constante: 0.20, regular: 0.40, esporadico: 0.40 } },
  alta: { label: 'Participación alta', mix: { constante: 0.40, regular: 0.40, esporadico: 0.20 } },
  // Sensibilidad al ruido de agua (el supuesto que más mueve el piso de error), con participación base.
  aguaBaja: { label: 'Participación base, ruido de agua ×0,5', mix: { constante: 0.20, regular: 0.40, esporadico: 0.40 }, waterScale: 0.5 },
  aguaAlta: { label: 'Participación base, ruido de agua ×1,5', mix: { constante: 0.20, regular: 0.40, esporadico: 0.40 }, waterScale: 1.5 },
}

export const PARAMS = Object.freeze(Object.fromEntries(PARAM_LIST.map((p) => [p.id, p])))
PARAMS.rmrSigma.value = PARAMS.mifflinBand.value / normalQuantile((1 + PARAMS.mifflinWithin.value) / 2)

export const v = (id) => PARAMS[id].value
export const toKcal = (kj) => kj * KCAL_PER_KJ

export function verificationSummary() {
  const unverified = PARAM_LIST.filter((p) => !p.verified)
  return {
    total: PARAM_LIST.length,
    unverified: unverified.length,
    unverifiedLiterature: unverified.filter((p) => p.status !== 'supuesto').map((p) => p.id),
  }
}

// Escenarios solo del Sprint 3 (no entran en la línea base del Sprint 1).
// registroExacto: la ingesta registrada es la real (sin subregistro, sin omitir días
// de exceso, sin evitar registrar días altos). Sirve para comprobar que el gasto
// estimado converge al gasto REAL cuando el registro es fiel.
export const CALIBRATION_SCENARIOS = {
  registroExacto: { label: 'Participación base, registro exacto', mix: SCENARIOS.base.mix, exactLogging: true },
  // Sprint 5: más niveles de ruido para la recuperación de parámetros.
  agua2: { label: 'Participación base, ruido de agua ×2', mix: SCENARIOS.base.mix, waterScale: 2 },
  agua3: { label: 'Participación base, ruido de agua ×3', mix: SCENARIOS.base.mix, waterScale: 3 },
  subregistroX2: { label: 'Participación base, subregistro ×2', mix: SCENARIOS.base.mix, underScale: 2 },
}
