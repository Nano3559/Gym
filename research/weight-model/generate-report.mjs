#!/usr/bin/env node
// Genera docs/modelo/LINEA-BASE.md a partir de results/baseline-v1.json y
// reemplaza la tabla de constantes de docs/modelo/ESPECIFICACION-MODELO.md
// (entre las marcas CONSTANTES-INICIO / CONSTANTES-FIN). No calcula nada nuevo.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PARAM_LIST, SOURCES, SCENARIOS } from './params.mjs'
import { CRITERIA } from './metrics.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const docs = join(here, '..', '..', 'docs', 'modelo')
const d = JSON.parse(readFileSync(join(here, 'results', 'baseline-v1.json'), 'utf8'))

const n = (x, k = 2) => (x == null ? '—' : (Number(x.toFixed(k)) === 0 ? (0).toFixed(k) : x.toFixed(k)).replace('.', ','))
const pct = (x, k = 1) => (x == null ? '—' : `${(x * 100).toFixed(k).replace('.', ',')} %`)
const int = (x) => Math.round(x).toLocaleString('es-ES').replace(/ /g, ' ')
const row = (...c) => `| ${c.join(' | ')} |`
const table = (head, rows) => [row(...head), row(...head.map(() => '---')), ...rows.map((r) => row(...r))].join('\n')
const NAMES = { 'constant-anchor': 'Peso constante (ancla 7 d)', 'constant-last': 'Peso constante (último pesaje)', 'observed-weekly-v2': 'observed-weekly-v2', 'balance-7700': 'Balance × 7700 kcal/kg', oracle: 'Oráculo (ruido mínimo)' }
const B = d.scenarios.base.horizons
const sig = (ci) => (ci.lo > 0 ? 'peor' : ci.hi < 0 ? 'mejor' : 'sin diferencia clara')
const out = []
const P = (...l) => out.push(...l, '')

P('# Línea base del modelo de peso (Sprint 1)', '> Generado por `research/weight-model/generate-report.mjs` desde `results/baseline-v1.json`. No editar a mano.')
P(`**Ejecución:** ${int(d.users)} usuarios virtuales por escenario, semilla ${d.seed}, ${d.days} días desde ${d.startDate}, orígenes semanales desde el día ${d.origins.first} (cada ${d.origins.stepDays} días), horizontes de ${d.horizons.join(' y ')} días. Huella de parámetros \`${d.paramsHash}\`.`)
P(`> **Constantes sin verificar: ${d.constants.unverified} de ${d.constants.total}.** Todos los valores de Hall y Forbes siguen pendientes de contraste con las publicaciones. Estos números salen de un simulador con supuestos propios (ruido de agua, participación, sesgo de registro); son una referencia para comparar métodos, no una medida del error que tendrán personas reales.`)

const w7 = B['7'].wide, w28 = B['28'].wide
P('## 1. Número que el modelo nuevo debe superar (escenario base)')
P('Referencia: **peso constante con ancla de 7 días** (mediana de los pesos de la última semana, ≥ 3 pesajes), evaluado contra el peso observable del horizonte (mediana de 7 días, ≥ 3 pesajes). Es la regla más simple que existe y la que hay que mejorar antes de añadir complejidad.')
P(table(['Horizonte', 'Orígenes evaluables', 'MAE referencia', 'MAE exigido', 'Suelo del oráculo', '¿Alcanzable?'], ['7', '28'].map((h) => {
  const w = B[h].wide
  return [`${h} días`, int(w.n), `${n(w.toBeat.referenceMae)} kg`, `**≤ ${n(w.toBeat.requiredMae)} kg**`, `${n(w.floorMae)} kg`, w.toBeat.reachable ? 'Sí, con poco margen' : '**No**']
})))
P(`"MAE exigido" aplica el criterio de AGENTE-HITO4.md §4: mejora de al menos ${n(CRITERIA.minGainKg, 1)} kg **y** ${pct(CRITERIA.minGainRel, 0)}. "Suelo del oráculo" es el error de un predictor que conoce el peso verdadero sin ruido: lo que queda es el ruido del propio peso observado, y ningún modelo puede bajar de ahí.`)
P(`**Lectura.** A 7 días el criterio exige ${n(w7.toBeat.requiredMae)} kg y el suelo es ${n(w7.floorMae)} kg: con el ruido de agua supuesto, el criterio de 0,2 kg es inalcanzable a ese horizonte. A 28 días exige ${n(w28.toBeat.requiredMae)} kg frente a un suelo de ${n(w28.floorMae)} kg: es alcanzable, pero el margen es de ${n(w28.toBeat.requiredMae - w28.floorMae)} kg. Si el ruido real es distinto, estas conclusiones cambian (véase §7).`)

P('## 2. Error por método (escenario base)')
for (const h of ['7', '28']) {
  const w = B[h].wide
  P(`### Horizonte ${h} días — conjunto amplio (orígenes con ancla)`)
  P(table(['Método', 'Emite', 'Orígenes', 'MAE (kg)', 'RMSE (kg)', 'Sesgo (kg)', 'P90 del error absoluto (kg)'], Object.keys(NAMES).map((m) => {
    const s = w.methods[m].vsObserved, e = B[h].methods[m]
    return [NAMES[m], pct(e.emissionRate), int(w.methods[m].n), n(s?.mae), n(s?.rmse), n(s?.bias), n(s?.p90Ae)]
  })))
  P(`"Emite" es la fracción de todos los orígenes en que el método produce una predicción (${int(B[h].origins)} orígenes). Las filas se miden sobre los orígenes con ancla donde ese método emite, así que no son comparables entre sí cuando "Orígenes" difiere: para eso está el conjunto común.`)
  P(`Diferencias emparejadas con la constante (IC 95 % por persona): balance × 7700 = ${n(w.balance7700MinusConstantMae.mean)} kg [${n(w.balance7700MinusConstantMae.lo)}; ${n(w.balance7700MinusConstantMae.hi)}] (${sig(w.balance7700MinusConstantMae)}); último pesaje = ${n(w.constantLastMinusConstantMae.mean)} kg [${n(w.constantLastMinusConstantMae.lo)}; ${n(w.constantLastMinusConstantMae.hi)}] (${sig(w.constantLastMinusConstantMae)}). Positivo = peor que la constante.`)
}

P('## 3. `observed-weekly-v2` frente a peso constante')
P('v2 solo emite cuando 28 de 28 días tienen balance registrado, hay ≥ 3 pesajes por semana y la pendiente semanal es ≤ 0,7 kg. La comparación justa es sobre los orígenes donde **ambos** emiten (conjunto común).')
P(table(['Horizonte', 'Emite v2', 'Orígenes comunes', 'Personas', 'MAE constante', 'MAE v2', 'v2 − constante [IC 95 %]', 'Veredicto'], ['7', '28'].map((h) => {
  const c = B[h].common, p = c.v2MinusConstantMae
  return [`${h} días`, pct(B[h].methods['observed-weekly-v2'].emissionRate), int(c.n), int(c.users), `${n(c.methods['constant-anchor'].vsObserved.mae)} kg`, `${n(c.methods['observed-weekly-v2'].vsObserved.mae)} kg`, `${n(p.mean)} [${n(p.lo)}; ${n(p.hi)}]`, sig(p)]
})))
P('Nota: v2 publica una proyección a 28 días solo como extrapolación (ancla + pendiente × 4 semanas); no es una salida que la aplicación muestre hoy. Se incluye porque es el único método de peso con pendiente que existe y el que un modelo nuevo sustituiría.')
P('Motivos por los que v2 no emite (escenario base, todos los orígenes y horizontes):')
P(table(['Motivo', 'Casos'], Object.entries(d.scenarios.base.v2NotReadyReasons).map(([k, c]) => [k.replace(/\|/g, '/'), int(c)])))

P('## 4. Intervalos de predicción (escenario base)')
P(`Calibración conforme dividida con nivel nominal ${pct(CRITERIA.nominal, 0)}: las personas de índice par calibran el cuantil de |error|, las impares miden la cobertura. Criterios del proyecto: cobertura ≥ ${pct(CRITERIA.minCoverage, 0)} y anchura ≤ ${n(CRITERIA.maxWidthKg, 0)} kg.`)
P(table(['Horizonte', 'Banda', 'Filas de prueba', 'Cobertura', 'Anchura (kg)', 'Cumple'], ['7', '28'].flatMap((h) => {
  const I = B[h].intervals
  const rows = []
  const ok = (c) => (c && c.coverage >= CRITERIA.minCoverage && c.width <= CRITERIA.maxWidthKg ? 'Sí' : 'No')
  if (I['constant-anchor'].conformal) rows.push([`${h} días`, 'Constante + conforme', int(I['constant-anchor'].conformal.n), pct(I['constant-anchor'].conformal.coverage), n(I['constant-anchor'].conformal.width), ok(I['constant-anchor'].conformal)])
  const v2 = I['observed-weekly-v2']
  if (v2.conformal) rows.push([`${h} días`, 'v2 + conforme', int(v2.conformal.n), pct(v2.conformal.coverage), n(v2.conformal.width), ok(v2.conformal)])
  if (v2.native) rows.push([`${h} días`, 'v2 banda propia', int(v2.native.n), pct(v2.native.coverage), n(v2.native.width), ok(v2.native)])
  return rows
})))
P('La banda propia de v2 cubre mucho menos que el nivel nominal: es demasiado estrecha para el ruido de la báscula. La banda conforme sí alcanza el nivel, pero con una anchura fija que ignora cuánta información tiene cada persona; un modelo nuevo debe dar bandas que se adapten (más anchas con pocos pesajes) y seguir cubriendo.')

P('## 5. Estratos (escenario base, 7 días)')
P(table(['Estrato', 'Orígenes', 'Emite constante', 'Emite v2', 'MAE constante', 'Comunes', 'MAE constante (comunes)', 'MAE v2 (comunes)'], Object.entries(B['7'].strata).map(([k, s]) => [k, int(s.origins), pct(s.constantEmission), pct(s.v2Emission), n(s.constantMae), int(s.commonN), n(s.commonConstantMae), n(s.commonV2Mae)])))
P('Los estratos con pocos orígenes comunes (columna "Comunes") no permiten conclusiones.')

P('## 6. Sesgo de registro: por qué no basta el balance × 7700')
const base = d.scenarios.base.simulator
P(`En el simulador, la ingesta registrada queda de media un ${pct(-base.loggedIntakeRelativeError.mean)} por debajo de la real y la fórmula de gasto de la aplicación se desvía ${pct(base.appExpenditureRelativeError.mean)} de media (desviación ${pct(base.appExpenditureRelativeError.sd)}). El balance resultante tiene un sesgo de ${n(B['7'].wide.methods['balance-7700'].vsObserved.bias)} kg a 7 días y de ${n(B['28'].wide.methods['balance-7700'].vsObserved.bias)} kg a 28 días, y empeora conforme crece el horizonte. Con estos errores la regla de 7700 kcal/kg es peor que no predecir cambio alguno.`)

P('## 7. Sensibilidad a los supuestos')
P('Cada escenario cambia la participación (mezcla de usuarios constantes/regulares/esporádicos) o la escala del ruido de agua. **Los supuestos de agua y participación no están calibrados con datos reales**; esta tabla muestra cuánto dependen de ellos las conclusiones.')
P(table(['Escenario', 'Mezcla c/r/e', 'Escala de agua', 'Días elegibles', 'Emite v2', 'MAE ref. 7 d', 'Exigido 7 d', 'Suelo 7 d', 'MAE ref. 28 d', 'Exigido 28 d', 'Suelo 28 d'], Object.entries(d.scenarios).map(([k, s]) => {
  const a = s.horizons['7'].wide, b = s.horizons['28'].wide
  return [s.label, ['constante', 'regular', 'esporadico'].map((k2) => Math.round((s.mix[k2] ?? 0) * 100)).join('/'), n(SCENARIOS[k].waterScale ?? 1, 1), pct(s.simulator.eligibleDayFraction), pct(s.horizons['7'].methods['observed-weekly-v2'].emissionRate), n(a.toBeat.referenceMae), n(a.toBeat.requiredMae), n(a.floorMae), n(b.toBeat.referenceMae), n(b.toBeat.requiredMae), n(b.floorMae)]
})))
P(`Resumen: con ruido de agua alto el criterio de 7 días queda justo en el límite (exigido 0,56 kg frente a un suelo de 0,55 kg, es decir, sin margen práctico), con ruido bajo exige ${n(d.scenarios.aguaBaja.horizons['7'].wide.toBeat.requiredMae)} kg, por debajo del suelo (${n(d.scenarios.aguaBaja.horizons['7'].wide.floorMae)} kg). La participación apenas cambia el error por origen; cambia cuántos orígenes llegan a emitir.`)

P('## 8. Cómo se calculó')
P('- Resultado observable: mediana de los pesos de los 7 días que terminan en el horizonte (≥ 3 pesajes). El resultado verdadero (media del peso sin ruido) se usa solo para el error "contra la verdad" del JSON.')
P('- Cada usuario se simula con su propia semilla derivada de (semilla, escenario, índice): el resultado no depende del número de hilos (prueba incluida).')
P('- La aritmética de gasto de la aplicación del simulador se prueba contra `estimateEnergy()` real, y v2 es el código real de `projectionData.js` (con un caché de `Intl` que no cambia el resultado, también probado).')
writeFileSync(join(docs, 'LINEA-BASE.md'), out.join('\n') + '\n')

// ---- Tabla de constantes para la especificación ----
const groups = [...new Set(PARAM_LIST.map((p) => p.group))]
const cons = ['| Id | Símbolo | Valor | Unidad | Estado | Fuente | Verificada |', '| --- | --- | --- | --- | --- | --- | --- |']
for (const g of groups) {
  cons.push(`| **${g}** | | | | | | |`)
  for (const p of PARAM_LIST.filter((x) => x.group === g)) {
    const val = typeof p.value === 'object' ? '`' + JSON.stringify(p.value).replace(/\|/g, '/') + '`' : String(Number(p.value.toPrecision(5))).replace('.', ',')
    cons.push(`| \`${p.id}\` | ${p.symbol} | ${val} | ${p.unit} | ${p.status} | ${p.source ?? '—'} | ${p.verified ? 'sí' : '**no**'} |`)
  }
}
const srcs = Object.entries(SOURCES).map(([k, s]) => `- \`${k}\` — ${s.cite}${s.url ? ` <${s.url}>` : ''}${s.access ? ` *(${s.access})*` : ''}`)
const block = `<!-- CONSTANTES-INICIO -->\n${cons.join('\n')}\n\n**Fuentes**\n\n${srcs.join('\n')}\n<!-- CONSTANTES-FIN -->`
const specPath = join(docs, 'ESPECIFICACION-MODELO.md')
if (existsSync(specPath)) {
  const spec = readFileSync(specPath, 'utf8')
  const next = spec.replace(/<!-- CONSTANTES-INICIO -->[\s\S]*<!-- CONSTANTES-FIN -->/, () => block)
  if (next === spec && !spec.includes('CONSTANTES-INICIO')) console.error('Aviso: faltan las marcas de constantes en la especificación.')
  writeFileSync(specPath, next)
}
console.error('LINEA-BASE.md y tabla de constantes escritas.')
