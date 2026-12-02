#!/usr/bin/env node
// Genera docs/modelo/CALIBRACION.md desde results/calibration-v1.json.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { CALIBRATION_CONFIG, CALIBRATION_NOTES } from '../../frontend-web/src/lib/energyCalibration.js'

const here = dirname(fileURLToPath(import.meta.url))
const d = JSON.parse(readFileSync(join(here, 'results', 'calibration-v1.json'), 'utf8'))
const n = (x, k = 0) => (x == null ? '—' : (Number(x.toFixed(k)) === 0 ? (0).toFixed(k) : x.toFixed(k)).replace('.', ','))
const pct = (x) => (x == null ? '—' : `${(x * 100).toFixed(0)} %`)
const row = (...c) => `| ${c.join(' | ')} |`
const table = (head, rows) => [row(...head), row(...head.map(() => '---')), ...rows.map((r) => row(...r))].join('\n')
const S = d.scenarios
const out = []
const P = (...l) => out.push(...l, '')

P('# Calibración individual del gasto (Sprint 3)', '> Generado por `research/weight-model/calibration-report.mjs` desde `results/calibration-v1.json`. No editar a mano.')
P(`**Ejecución:** ${d.users} usuarios virtuales por escenario, semilla ${d.seed}. Código: \`frontend-web/src/lib/energyCalibration.js\` (módulo puro) y \`research/weight-model/calibration-eval.mjs\`.`)
P('> **Estado:** las constantes de Hall y Forbes que usa la densidad energética siguen **sin verificar**, y el simulador conserva sus supuestos propios (ruido de agua, participación, subregistro). Los números describen el comportamiento del método en ese simulador, no el de personas reales.')

P('## 1. Qué hace el método')
P('1. **Gasto efectivo observado** en una ventana de 28 días: `ingesta registrada media − densidad_energética(F) · pendiente del peso`. La densidad sale de la partición de Forbes con la masa grasa estimada (no se usa 7700 kcal/kg). La pendiente es de mínimos cuadrados con recorte de picos y varianza ajustada a la autocorrelación del agua.')
P('2. **Solo cuentan los días con alimentación completa** (`daily_tracking_status.meals_complete`). Un día sin ese marcador no aporta ingesta: ni como 0 kcal ni dentro de la media. Si la fracción de días completos es baja, la observación gana incertidumbre.')
P('3. **Contracción:** el estado es un desfase en kcal/día respecto a la fórmula de la aplicación (misma semántica que el ajuste anterior). Cada revisión mueve el desfase hacia la observación una fracción K = P/(P+R) que baja cuando la observación es ruidosa (pocos pesajes, pocos días registrados, pendiente incierta). La varianza de cada observación se multiplica por 4 porque ventanas semanales de 28 días comparten el 75 % de sus datos.')
P('4. **Límite por revisión:** como el ajuste anterior, como máximo 25 kcal/día cada 7 días. El tope absoluto de ±200 kcal se sustituye por un tope relativo del 35 % de la fórmula (véase §3 sobre por qué).')
P('5. **Intervalos:** la predicción lleva una desviación que incluye la incertidumbre del gasto, de la ingesta, de la densidad y del ruido del peso. El intervalo es `punto ± q·sd`, con q calibrado por método conforme dividido (personas pares calibran, impares evalúan). Con pocos datos la desviación es grande y el intervalo sale ancho solo.')
P('**Qué estima en realidad.** El peso solo permite aprender el gasto *efectivo*: el gasto que, junto con la ingesta *registrada*, explica la tendencia. Si la gente registra de menos, el gasto efectivo queda por debajo del real. Los dos errores (fórmula de gasto y sesgo de registro) no se pueden separar con el peso. Por eso se evalúa contra dos objetivos: el **efectivo** (lo identificable) y el **real** (lo que el simulador conoce).')

const weeks = ['2', '4', '8', '12', '16', '20', '24']
const sc = (s, v) => S[s].variants[v].expenditure
P('## 2. Convergencia del gasto')
for (const [key, title] of [['registroExacto', 'Registro exacto (ingesta registrada = real)'], ['base', 'Escenario base (subregistro y días altos omitidos)']]) {
  P(`### ${title}`)
  const cal = sc(key, 'calibrado'), free = sc(key, 'sin límite de paso')
  P(table(['Semana desde el primer pesaje', 'Usuarios', 'Con observación', 'Error de la fórmula vs real (kcal)', 'Calibrado vs real', 'Sin límite de paso vs real', 'Fórmula vs efectivo', 'Calibrado vs efectivo', 'Sin límite vs efectivo', 'Dentro de ±150 del real: fórmula / calibrado'],
    weeks.filter((w) => cal[w]).map((w) => [w, cal[w].n, pct(cal[w].observed), n(cal[w].formulaVsTrue.mae), n(cal[w].estVsTrue.mae), n(free[w].estVsTrue.mae), n(cal[w].formulaVsEffective.mae), n(cal[w].estVsEffective.mae), n(free[w].estVsEffective.mae), `${pct(cal[w].formulaWithin150True)} / ${pct(cal[w].withinTrue150)}`])))
  const e = cal['24']
  P(`Sesgo del calibrado respecto al gasto real en la semana 24: ${n(e.estVsTrue.bias)} kcal/día (sin límite de paso: ${n(free['24'].estVsTrue.bias)}). Cobertura del intervalo posterior al 90 % sobre el gasto efectivo: ${pct(e.posteriorCoverage)} (nominal 90 %; algo optimista).`)
}
P('Las columnas "vs real" y "vs efectivo" son error absoluto medio en kcal/día respecto a la media de 28 días del gasto verdadero y del gasto efectivo identificable, respectivamente.')

const ex = sc('registroExacto', 'calibrado'), exf = sc('registroExacto', 'sin límite de paso'), ex200 = sc('registroExacto', 'tope±200'), ba = sc('base', 'calibrado'), baf = sc('base', 'sin límite de paso'), ba200 = sc('base', 'tope±200')
P('## 3. Qué muestran los resultados')
P(`- **Con registro fiel el gasto estimado se acerca de forma sostenida al real, sin haber terminado de converger en 24 semanas:** el error medio pasa de ${n(ex['24'].formulaVsTrue.mae)} kcal (fórmula) a ${n(ex['24'].estVsTrue.mae)} kcal con el límite de 25 kcal/día por revisión y a ${n(exf['24'].estVsTrue.mae)} kcal sin límite. La fracción de usuarios dentro de ±150 kcal sube de ${pct(ex['24'].formulaWithin150True)} a ${pct(ex['24'].withinTrue150)} (${pct(exf['24'].withinTrue150)} sin límite). Es una mejora clara pero no una convergencia exacta: queda un error de ~${n(ex['24'].estVsTrue.mae, 0)} kcal en la semana 24 por el ruido del peso, y solo ${pct(ex['24'].observed)} de los orígenes tienen datos suficientes.`)
P(`- **Con el sesgo de registro del escenario base converge al gasto efectivo, no al real:** el error contra el efectivo baja de ${n(ba['24'].formulaVsEffective.mae)} a ${n(ba['24'].estVsEffective.mae)} kcal (${n(baf['24'].estVsEffective.mae)} sin límite), pero el error contra el real **no mejora** (fórmula ${n(ba['24'].formulaVsTrue.mae)}, calibrado ${n(ba['24'].estVsTrue.mae)}, sin límite ${n(baf['24'].estVsTrue.mae)}). Es la consecuencia de la identificabilidad: el método aprende que "comer lo registrado y gastar lo estimado" no explica el peso, y lo atribuye al gasto. No debe presentarse como "tu gasto real".`)
P(`- **El límite de 25 kcal/día por revisión frena la convergencia:** corregir 300 kcal exige al menos 12 revisiones semanales. Se mantuvo como se pidió; sin él el error contra el efectivo en la semana 24 baja de ${n(ba['24'].estVsEffective.mae)} a ${n(baf['24'].estVsEffective.mae)} kcal.`)
P(`- **El tope absoluto de ±200 kcal impide corregir el sesgo de registro:** en el escenario base el error contra el efectivo en la semana 24 es ${n(ba200['24'].estVsEffective.mae)} kcal con ±200 frente a ${n(ba['24'].estVsEffective.mae)} con el tope relativo; con registro exacto casi no cambia (${n(ex200['24'].estVsTrue.mae)} frente a ${n(ex['24'].estVsTrue.mae)}). Por eso se sustituyó por un tope relativo del 35 %. **Es una decisión a confirmar**: el límite de cambio por revisión sí se conservó.`)

P('## 4. Predicciones desde el día 1')
P('Se predice el peso observable (mediana de 7 días) a 7 y 28 días desde cada día de los primeros 14 días tras el primer pesaje y luego cada semana. "Constante" es la referencia de peso constante con la misma ancla. Cobertura y anchura son del intervalo conforme al 90 % medido en personas no usadas para calibrar.')
const buckets = ['día 1', 'días 2-7', 'días 8-14', 'semanas 3-5', 'semanas 6-12', 'semana 13 en adelante']
for (const h of ['7', '28']) {
  P(`### Horizonte de ${h} días (escenario base)`)
  const rows = []
  for (const [v, label] of [['calibrado', 'Calibrado, sin prior'], ['prior de subregistro', 'Calibrado + prior de subregistro']]) {
    const p = S.base.variants[v].predictions[h]
    for (const b of buckets) {
      const x = p.buckets[b]
      if (x) rows.push([label, b, x.n, `${n(x.mae, 2)} kg`, `${n(x.constantMae, 2)} kg`, `${n(x.bias, 2)} kg`, pct(x.coverage), `${n(x.width, 1)} kg`])
    }
  }
  P(table(['Variante', 'Etapa', 'Orígenes', 'MAE modelo', 'MAE constante', 'Sesgo modelo', 'Cobertura 90 %', 'Anchura media'], rows))
}
const b7 = S.base.variants.calibrado.predictions['7'].buckets, b28 = S.base.variants.calibrado.predictions['28'].buckets
const p7 = S.base.variants['prior de subregistro'].predictions['7'].buckets, p28 = S.base.variants['prior de subregistro'].predictions['28'].buckets
P(`**Lectura.** El primer día el intervalo es ancho (${n(b7['día 1'].width, 1)} kg a 7 días y ${n(b28['día 1'].width, 1)} kg a 28 días) y la cobertura es ${pct(b7['día 1'].coverage)} / ${pct(b28['día 1'].coverage)}, así que se cumple lo pedido para el arranque en frío. **Pero, sin prior, el intervalo no se estrecha lo bastante**: a partir de la semana 13 sigue en ${n(b7['semana 13 en adelante'].width, 1)} kg a 7 días y ${n(b28['semana 13 en adelante'].width, 1)} kg a 28 días, por encima del criterio de 4 kg a 28 días.`)
P(`**Precisión: este método todavía no supera al peso constante.** Con la fórmula como punto de partida el sesgo a 28 días llega a ${n(b28['días 8-14'].bias, 2)} kg porque el subregistro hace que el balance sugiera pérdidas que no ocurren. El prior de subregistro por IMC elimina ese sesgo (${n(p28['días 8-14'].bias, 2)} kg), pero el error medio sigue siendo mayor que el de la constante (${n(p28['semana 13 en adelante'].mae, 2)} kg frente a ${n(p28['semana 13 en adelante'].constantMae, 2)} kg a 28 días en la semana 13 en adelante): el ritmo de cambio que sale de ingesta − gasto tiene más ruido que el ritmo real, que es pequeño. Mejorar la precisión (por ejemplo, mezclar el ritmo del balance con la pendiente observada del peso) es trabajo del siguiente sprint.`)
P(`**Prior de subregistro:** sus valores (7 % + 1,2 % por punto de IMC sobre 22, tope 35 %) son los mismos que el simulador usa para generar el subregistro, así que el resultado con prior completo es **optimista**. La variante "a la mitad" (${n(S.base.variants['prior de subregistro a la mitad'].predictions['28'].buckets['días 8-14'].bias, 2)} kg de sesgo a 28 días en días 8-14) muestra lo que pasa si el prior acierta solo a medias; con registro exacto el mismo prior introduce un sesgo de +${n(S.registroExacto.variants['prior de subregistro'].predictions['28'].buckets['días 8-14'].bias, 2)} kg. Está **apagado por defecto** y necesita datos reales o una fuente verificada antes de activarse.`)

P('## 5. Constantes de esta calibración')
P(table(['Parámetro', 'Valor', 'Unidad', 'Estado', 'Nota'], Object.entries(CALIBRATION_NOTES).map(([k, [unit, status, note]]) => [`\`${k}\``, CALIBRATION_CONFIG[k] == null ? '—' : String(CALIBRATION_CONFIG[k]).replace('.', ','), unit, status, note])))
P('"heredado" = igual que el método anterior; "supuesto" = decisión de ingeniería sin calibrar con datos reales; "derivado" = se calcula de otro valor. Ninguna de las constantes de Hall/Forbes usadas (ρ_F, ρ_L, C₀, fórmula de grasa corporal) está verificada.')

P('## 6. Limitaciones y decisiones abiertas')
P('1. **Integración pendiente.** El módulo no sustituye todavía al ajuste dentro de `makeProjection`, ni toca la base de datos. Sustituirlo exige: una nueva versión de método (rompe las cadenas actuales, que se reinician al cambiar de versión), cambiar la validación de `save_progress_projection` (hoy rechaza `correction` fuera de ±200 y exige saltos ≤ 25), guardar el estado (desfase y varianza) en el snapshot, y adaptar `ProjectionPanel`. Se hace cuando confirmes el tope relativo y el esquema de guardado.')
P('2. **Tope de ±200 kcal.** Con el sesgo de registro simulado no puede converger; el tope relativo del 35 % es un supuesto. Con datos reales conviene elegirlo.')
P('3. **Gasto efectivo, no real.** Cualquier texto de la interfaz debe decir "gasto estimado según tu registro", no "tu gasto".')
P('4. **La precisión de la predicción no mejora aún al peso constante** (§4). El intervalo del día 1 es ancho como se pedía, pero la anchura posterior no baja del criterio de 4 kg a 28 días.')
P('5. **Selección de días registrados.** Si la gente omite los días de ingesta alta, la media de días completos es menor que la real; el método lo absorbe en el gasto efectivo mientras ese patrón se mantenga, y lo trata como incertidumbre extra según la fracción no registrada.')
P('6. **Dinámica simplificada.** Se asume un gasto efectivo constante dentro del horizonte (a 28 días el gasto baja con el peso perdido) y una masa grasa estimada con una fórmula de IMC sin verificar.')
P('7. **Todo sobre un simulador.** Participación, ruido de agua y subregistro son supuestos; los resultados con personas reales pueden diferir.')
writeFileSync(join(here, '..', '..', 'docs', 'modelo', 'CALIBRACION.md'), out.join('\n') + '\n')
console.error('CALIBRACION.md escrita.')
