#!/usr/bin/env node
// Genera docs/modelo/INCERTIDUMBRE.md desde results/forecast-v1.json.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { FORECAST_CONFIG, FORECAST_NOTES, DISCLAIMER } from '../../frontend-web/src/lib/forecast.js'

const here = dirname(fileURLToPath(import.meta.url))
const d = JSON.parse(readFileSync(join(here, 'results', 'forecast-v1.json'), 'utf8'))
const n = (x, k = 2) => (x == null ? '—' : (Number(x.toFixed(k)) === 0 ? (0).toFixed(k) : x.toFixed(k)).replace('.', ','))
const pct = (x, k = 1) => (x == null ? '—' : `${(x * 100).toFixed(k).replace('.', ',')} %`)
const row = (...c) => `| ${c.join(' | ')} |`
const table = (head, rows) => [row(...head), row(...head.map(() => '---')), ...rows.map((r) => row(...r))].join('\n')
const DEF = d.default, V = d.variants[DEF], B = V.scenarios.base.horizons
const H = ['7', '28', '84'], WK = { 7: '1 semana', 28: '4 semanas', 84: '12 semanas' }
const out = []
const P = (...l) => out.push(...l, '')

P('# Incertidumbre, escenarios y seguridad (Sprint 4)', '> Generado por `research/weight-model/forecast-report.mjs` desde `results/forecast-v1.json`. No editar a mano.')
P(`**Ejecución:** ${d.users} usuarios virtuales por escenario, semilla ${d.seed}. Código: \`frontend-web/src/lib/forecast.js\`, \`forecastCalibration.js\` (generado) y \`research/weight-model/forecast-eval.mjs\`. Variante evaluada: **${DEF}**.`)
P('> **Estado:** los cuantiles de los intervalos salen de los residuos de un simulador con supuestos propios (ruido de agua, participación, subregistro) y de constantes de Hall/Forbes sin verificar. La cobertura que se muestra es la del simulador; con personas reales hay que recalibrar.')

P('## 1. Resultado principal: cobertura nominal del 80 %')
P('Los cuantiles se calibran con las personas de índice par del escenario base y se miden en las de índice impar (no vistas). Cobertura medida al 80 % y, como control, al 90 %.')
P(table(['Horizonte', 'Orígenes', 'Cobertura 80 %', 'Cobertura 90 %', 'Anchura 80 %', 'Error medio', 'Error medio con peso constante'], H.map((h) => { const o = B[h].overall; return [WK[h], B[h].n, pct(o.coverage80), pct(o.coverage90), `${n(o.width80, 1)} kg`, `${n(o.mae)} kg`, `${n(o.constantMae)} kg`] })))
P(`Los tres horizontes quedan dentro de ±2 puntos del 80 % nominal. La anchura es la del intervalo del 80 %; a 12 semanas es de unos ${n(B['84'].overall.width80, 0)} kg.`)

P('## 2. Nivel de confianza (alta, media, baja)')
P(`Según los últimos 28 días: **alta** = al menos ${pct(FORECAST_CONFIG.highMinLogShare, 0)} de los días con la alimentación completa, ${FORECAST_CONFIG.highMinWeighIns} pesajes y al menos ${FORECAST_CONFIG.highMinRevisions} revisión de la calibración del gasto; **media** = al menos ${pct(FORECAST_CONFIG.midMinLogShare, 0)} de días completos, ${FORECAST_CONFIG.midMinWeighIns} pesajes y dos semanas de datos; **baja** = el resto. Cada nivel tiene su propio cuantil conforme, de modo que cada uno cubre cerca del 80 %.`)
const tierRows = []
for (const h of H) for (const t of ['alta', 'media', 'baja']) { const x = B[h].byTier[t]; tierRows.push([WK[h], t, x.n, pct(x.coverage80), pct(x.coverage80Pooled), `${n(x.width80, 1)} kg`, `${n(x.mae)} kg`, `${n(x.constantMae)} kg`]) }
P(table(['Horizonte', 'Confianza', 'Orígenes', 'Cobertura 80 % (cuantil propio)', 'Cobertura 80 % con un cuantil único', 'Anchura', 'Error medio', 'Error con peso constante'], tierRows))
P('Con un solo cuantil para todos los niveles, la confianza alta cubre menos del 80 % a 12 semanas y la baja más (columna "cuantil único"); por eso se calibra por nivel.')
P('**Qué NO demuestra el nivel de confianza.** Los niveles describen la cantidad y regularidad de los datos, y el simulador no muestra que predigan menos error: el error medio es casi igual en los tres niveles (y alta tiene incluso más error que el peso constante a 4 y 12 semanas). Lo que sí hace es repartir bien la cobertura. No hay que presentarlo como "más fiable" sin datos reales que lo respalden.')

P('### Cobertura por etapa (todas las confianzas)')
const stages = ['día 1', 'días 2-7', 'días 8-14', 'semanas 3-5', 'semanas 6-12', 'semana 13 en adelante']
P(table(['Etapa desde el primer pesaje', ...H.map((h) => `Cobertura ${WK[h]}`), ...H.map((h) => `Anchura ${WK[h]}`)], stages.map((s) => [s, ...H.map((h) => pct(B[h].byStage[s]?.coverage80)), ...H.map((h) => (B[h].byStage[s] ? `${n(B[h].byStage[s].width80, 1)} kg` : '—'))])))
P('El primer día el intervalo es el más ancho y cubre de más (cuantiles calibrados sobre todo el periodo). Se estrecha en las primeras semanas.')

P('## 3. Robustez: cuantiles calibrados en el escenario base, aplicados a otros supuestos')
P(table(['Escenario', ...H.map((h) => `Cobertura 80 % a ${WK[h]}`)], Object.entries(V.scenarios).map(([k, s]) => [k === 'base' ? 'base (personas impares)' : k, ...H.map((h) => pct(s.horizons[h].overall.coverage80))])))
P('Si el ruido del peso real es mayor que el supuesto (`aguaAlta`) la cobertura cae por debajo del 80 %; si es menor (`aguaBaja`) los intervalos sobran a corto plazo y faltan a 12 semanas. **Los cuantiles dependen de los supuestos del simulador**: son un punto de partida, no una garantía.')

P('## 4. Qué punto central se usa')
const names = Object.keys(d.variants)
P('Se compararon cuatro formas de calcular el punto central (las cuatro calibradas igual). Error medio en kg, escenario base (impares).')
P(table(['Variante', ...H.map((h) => `Error ${WK[h]}`), ...H.map((h) => `Anchura 80 % ${WK[h]}`)], [...names.map((k) => [k === DEF ? `**${k}**` : k, ...H.map((h) => n(d.variants[k].scenarios.base.horizons[h].overall.mae)), ...H.map((h) => `${n(d.variants[k].scenarios.base.horizons[h].overall.width80, 1)} kg`)]), ['peso constante', ...H.map((h) => n(B[h].overall.constantMae)), ...H.map(() => '—')]]))
P('Solo con el balance de energía (variante "balance") el error es mucho mayor que el del peso constante, porque el ritmo que sale de ingesta − gasto tiene más ruido que el ritmo real. Combinar con la pendiente del peso y contraer hacia «el peso no cambia» lo deja a la par del peso constante, con intervalos mucho más estrechos. **El modelo no supera claramente al peso constante en el simulador**: la ventaja del modelo es poder responder a escenarios de ingesta, no una mejor predicción central.')
P(`La contracción (${FORECAST_CONFIG.ratePriorSd} kg/día) está fijada cerca de la desviación del ritmo entre personas del propio simulador, así que su beneficio es **optimista**; con registros reales hay que estimarla.`)

P('## 5. Fecha de meta con rango')
P('Para personas del simulador con objetivo de perder peso, se fijó una meta de 1 kg o el 2 % por debajo del peso actual y se comparó el rango estimado (primer día en que se alcanza con el límite optimista y con el pesimista, dentro del intervalo del 80 %) con el día real en que se alcanzó el peso verdadero.')
const G = V.scenarios.base.goals
P(table(['Grupo', 'Casos', 'Con rango', 'Real dentro del rango', 'Real antes', 'Real después', 'Anchura mediana del rango', 'Sin fecha: acertó que no se alcanzaba'], Object.entries(G).map(([k, g]) => [k, g.n, g.estimada, pct(g.inRange / g.estimada), pct(g.before / g.estimada), pct(g.after / g.estimada), g.medianWidth == null ? '—' : `${g.medianWidth} días`, `${g.outCorrect} de ${g.fuera}`])))
P('El rango contiene el día real en torno al 88 % de las veces (más que el 80 % porque combina dos extremos de la banda). Es **ancho** (más de seis semanas de mediana), y cuando el método dice que no hay fecha dentro de 12 semanas acierta solo la mitad de las veces: el mensaje no debe leerse como «no llegarás».')

P('## 6. Guardas')
P(table(['Guarda', 'Valor', 'Unidad', 'Estado', 'Nota'], Object.entries(FORECAST_NOTES).map(([k, [unit, status, note]]) => [`\`${k}\``, k === 'horizons' ? '1, 4 y 12 semanas' : k === 'scenarioMultipliers' ? FORECAST_CONFIG.scenarioMultipliers.join(' y ').replace(/\./g, ',') : String(FORECAST_CONFIG[k] ?? '—').replace('.', ','), unit, status, note])))
P(`1. **Tope de ritmo semanal:** el cambio previsto no supera ${(FORECAST_CONFIG.maxWeeklyFraction * 100).toFixed(0)} % del peso por semana; si el balance sugiere más, se limita y se avisa. Se activó en el ${pct(B['28'].rawCapShare)} de las previsiones a 4 semanas del escenario base. En la fecha de meta fija un mínimo de días.`)
P('2. **Piso calórico:** los escenarios nunca bajan de él; si la ingesta registrada ya está por debajo, se avisa de que puede faltar registro y no se ofrecen escenarios de comer menos.')
P(`3. **Edad ${FORECAST_CONFIG.ageMin}–${FORECAST_CONFIG.ageMax} años:** fuera del rango (o sin edad, sin sexo o con IMC fuera de 15–60) no se calcula previsión y se explica el motivo.`)
P(`4. **Mensaje:** toda respuesta, incluso las sin previsión, lleva el texto «${DISCLAIMER}»`)
P('Los pisos y el tope (1 %) son supuestos de ingeniería: **hay que contrastarlos con una guía clínica antes de producción**.')

P('## 7. Limitaciones y decisiones abiertas')
P('1. **Integración pendiente.** `forecast.js` no está conectado a la interfaz ni a la base de datos (ver CALIBRACION.md §6). Mostrar escenarios y fechas exige diseño de pantalla y decidir qué se guarda.')
P('2. **Cuantiles del simulador.** Hay que recalibrarlos con registros reales; `FORECAST_CALIBRATION.calibrated` es `true` solo por haberse calibrado en el simulador.')
P('3. **Calibrar por nivel reparte la cobertura, no la precisión** (§2).')
P('4. **A 12 semanas** se supone ingesta constante; en el simulador el cumplimiento decae, y el intervalo (~5 kg) lo absorbe a costa de ser poco útil. La dinámica incluye una caída del gasto de 18 kcal/kg/día (supuesto derivado de Hall, sin verificar).')
P('5. **Fecha de meta** (§5): rango ancho y evaluación sobre metas modestas; no se evaluaron metas de más de 5 kg.')
P('6. **Escenarios de ingesta** no se evalúan contra el simulador (no hay contrafactual): solo se comprueba su coherencia (más ingesta → más peso) y el piso.')
writeFileSync(join(here, '..', '..', 'docs', 'modelo', 'INCERTIDUMBRE.md'), out.join('\n') + '\n')
console.error('INCERTIDUMBRE.md escrita.')
