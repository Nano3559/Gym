// Genera docs/modelo/VALIDACION.md desde results/recovery-v1.json, results/gate-v1.json y (si existe) el backtest de DIETFITS.
//   node research/weight-model/validation-report.mjs [--dietfits <backtest-newmodel.json>]
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []))
const rec = JSON.parse(readFileSync(join(here, 'results', 'recovery-v1.json'), 'utf8'))
const gate = JSON.parse(readFileSync(join(here, 'results', 'gate-v1.json'), 'utf8'))
const rules = JSON.parse(readFileSync(join(here, 'gate-v1.json'), 'utf8'))
const df = args.dietfits && existsSync(args.dietfits) ? JSON.parse(readFileSync(args.dietfits, 'utf8')) : null
const n = (x, d = 2) => (x == null || !Number.isFinite(x) ? '—' : x.toFixed(d).replace('.', ','))
const pct = (x) => (x == null ? '—' : `${(100 * x).toFixed(0)} %`)
const yn = (b) => (b ? 'sí' : 'no')
const L = []
const out = (s = '') => L.push(s)
const d = gate.decision

out('# Validación sin recolectar datos nuevos (Sprint 5)')
out()
out('> GENERADO por `research/weight-model/validation-report.mjs`. No editar a mano.')
out()
out('## Advertencias que gobiernan todo este documento')
out()
out('- Las constantes de Hall y Forbes **no están verificadas** (`verified:false`). Nada aquí las valida.')
out('- Todo lo simulado depende de los supuestos del simulador (ruido del agua, subregistro, arquetipos). Un buen resultado simulado no prueba nada sobre personas reales.')
out('- DIETFITS es un **test ya observado**: cualquier resultado es exploratorio y no es evidencia independiente.')
out('- El backtest real de DIETFITS ' + (df ? 'se ejecutó con el CSV verificado de la persona responsable.' : '**no se ejecutó en el entorno de desarrollo**: el CSV no estaba disponible. El arnés está probado solo con datos sintéticos.'))
out()
out(`## Decisión de la compuerta: **${d.makeDefault ? 'el modelo nuevo pasa a predeterminado' : 'el modelo nuevo NO pasa a predeterminado'}**`)
out()
out('Resultado: ' + (d.makeDefault ? '`new-model-default`.' : '`scenario-tool-only-keep-observed-weekly-v2`: queda como herramienta de escenarios y se conserva `observed-weekly-v2` como método predeterminado.'))
out()
for (const r of d.reasons) out(`- ${r}`)
out()
out(`Las reglas están congeladas en \`research/weight-model/gate-v1.json\` (versión \`${rules.version}\`), fijadas antes de ver cualquier resultado de DIETFITS.`)
out()

out('## 1. Recuperación de parámetros en el simulador')
out()
out(`Semilla ${rec.seed}, ${rec.users} personas por nivel. Se calibra semana a semana y se compara con la verdad del simulador a las 12 y 24 semanas. «Gasto efectivo» = ingesta registrada media menos almacenamiento (es lo identificable; absorbe error de fórmula y subregistro).`)
out()
out('| Nivel (semana 24) | Pendiente: RMSE (kg/día) | σ del agua: razón | Gasto efectivo: MAE (kcal) | MAE solo fórmula (kcal) | Cobertura posterior 90 % | Atenuación del desvío | Corr. desvío estimado–real |')
out('|---|---|---|---|---|---|---|---|')
for (const [k, lv] of Object.entries(rec.levels)) {
  const w = lv.byWeek['24']
  if (!w) continue
  out(`| ${lv.label ?? k} | ${n(w.slopeRmse, 4)} | ${n(w.sigmaRatio)} | ${n(w.eeEffMae, 0)} | ${n(w.formulaMae, 0)} | ${pct(w.posteriorCoverage90)} | ${n(w.offsetAttenuation)} | ${n(w.offsetCorr)} |`)
}
out()
const base = rec.levels.base.byWeek['24']
out('Lectura:')
out()
out(`- La pendiente de peso individual se estima con ruido: RMSE ${n(base.slopeRmse, 4)} kg/día frente a una dispersión real de ${n(base.slopeTrueSd, 4)}. Con ruido de agua mayor empeora de forma proporcional.`)
out(`- La σ del agua se recupera bien (razón ≈ ${n(base.sigmaRatio)}) en todos los niveles.`)
out(`- El gasto efectivo mejora respecto de usar solo la fórmula (MAE ${n(base.eeEffMae, 0)} vs ${n(base.formulaMae, 0)} kcal), pero el desvío calibrado se atenúa (factor ${n(base.offsetAttenuation)}): se contrae hacia la fórmula, como se diseñó.`)
out(`- Identificabilidad: el desvío estimado sigue a la **suma** de error de fórmula y subregistro (r = ${n(base.corrWithSum)}), no a cada parte por separado (r = ${n(base.corrWithFormulaError)} y ${n(base.corrWithUnderreport)}). Con registro exacto recupera el error de fórmula (r = ${n(rec.levels.registroExacto.byWeek['24']?.corrWithFormulaError)}).`)
out('- Con subregistro doble la cobertura posterior cae por debajo de la nominal: el modelo no puede separar subregistro de gasto y lo trata como error de fórmula.')
out()

out('## 2. Compuerta en el simulador (horizonte 7 días)')
out()
out(`${gate.users} personas por escenario, semilla ${gate.seed}. Referencia = la mejor entre \`observed-weekly-v2\` y la constante (ancla de 7 días) en los mismos orígenes. Criterios de \`AGENTE-HITO4.md\` §4: reducir el MAE ≥ 0,2 kg y ≥ 5 % con cota inferior bootstrap positiva; |sesgo| ≤ 0,5 kg; cobertura ≥ 85 % al 90 % nominal; ancho ≤ 4 kg.`)
out()
out('| Escenario | n | Referencia | MAE referencia | MAE requerido | MAE modelo nuevo | MAE v2 | Piso (oráculo) | Dif. media vs ref. [IC 95 %] | Sesgo | Cobertura 90 % | Ancho 90 % |')
out('|---|---|---|---|---|---|---|---|---|---|---|---|')
for (const [k, s] of Object.entries(gate.scenarios)) {
  const p = s.newMinusReference, cov = typeof s.coverage90 === 'object' ? s.coverage90?.coverage ?? s.coverage90?.rate ?? s.coverage90?.p : s.coverage90
  out(`| ${k} | ${s.commonN} | ${s.reference === 'ca' ? 'constante' : 'v2'} | ${n(s.referenceMae, 3)} | ${n(s.requiredMae, 3)} | ${n(s.newMae, 3)} | ${n(s.v2Mae, 3)} | ${n(s.oracleMae, 3)} | ${n(p.mean, 3)} [${n(p.lo, 3)}; ${n(p.hi, 3)}] | ${n(s.biasKg, 3)} | ${pct(cov)} | ${n(s.width90Kg, 2)} |`)
}
out()
const b = gate.scenarios.base
out(`Resultado en el escenario base: ${Object.entries(b.checks).filter(([k]) => k !== 'notWorseThanReference').map(([k, v]) => `${k}: ${yn(v)}`).join('; ')}.`)
out(`El MAE requerido (${n(b.requiredMae, 3)} kg) ${b.floorReachable ? 'es alcanzable' : 'queda por debajo del piso del oráculo'}: a 7 días el error está dominado por el ruido de agua del resultado observado (piso ${n(b.oracleMae, 3)} kg), por lo que el criterio de 0,2 kg es estructuralmente muy exigente a este horizonte.`)
out()
out('## 3. Backtest con DIETFITS (exploratorio)')
out()
out('Protocolo congelado `protocol-v2.json` (semilla 407, partición por participante 60/15/10/15). El modelo nuevo **no se entrena** con DIETFITS: es zero-shot con peso inicial, ingesta e gasto basales, perfil fijo (IMC 33, 40 años, mujer) y **sin conocer la dieta asignada**. Los Ridge y el boosting se reentrenan con el mismo código `fit_candidates` y deben reproducir `evidence/benchmark-v2.json`.')
out()
if (df) {
  out('| Método | MAE (kg) | Sesgo (kg) |')
  out('|---|---|---|')
  for (const [k, m] of Object.entries(df.metrics)) out(`| ${k} | ${n(m.mae_kg, 3)} | ${n(m.bias_kg, 3)} |`)
  out()
  out(`Mejor referencia: \`${df.best_reference}\`. Cota inferior 95 % de (MAE referencia − MAE modelo nuevo): ${n(df.non_worsening.lower_95_of_reference_minus_new_kg, 3)} kg; tolerancia de no empeoramiento −${n(df.non_worsening.tolerance_kg, 1)} kg → **${df.non_worsening.passes ? 'no empeora' : 'empeora'}**. Evidencia exploratoria, test reutilizado.`)
} else {
  out('**Sin resultado.** Para ejecutarlo localmente (con el CSV verificado y `data-review.json`):')
  out()
  out('```')
  out('cd research/hito4-ml')
  out('python dietfits_backtest_new_model.py --csv data/All_outcomes_v4.csv --review data-review.json --out runs/newmodel-v1 --acknowledge-reused-test')
  out('node ../weight-model/gate-eval.mjs --dietfits runs/newmodel-v1/backtest-newmodel.json')
  out('node ../weight-model/validation-report.mjs --dietfits runs/newmodel-v1/backtest-newmodel.json')
  out('```')
  out()
  out('Mientras no exista, la compuerta permanece cerrada. Esperable: como el modelo nuevo no conoce la dieta, tenderá a predecir poco cambio, mientras DIETFITS perdió ≈ 5,8 kg en promedio; es probable que no supere a los Ridge/media de entrenamiento.')
}
out()
out('## 4. Modo sombra')
out()
out('- Migración `20261128000027_shadow_forecasts.sql`: tabla `progress_shadow_forecasts` (RLS de solo lectura propia, filas inmutables) y RPCs `save_shadow_forecast` / `get_shadow_forecasts`. Una emisión como máximo por semana, siempre con corte de ayer, respeta la pausa de estimaciones.')
out('- Cliente: `shadowForecast.js` (adaptador de días, repetición de la calibración, registro doble v2 + modelo nuevo a 7/28/84 días, evaluación al madurar con `maturedOutcome`, compartido con `evaluateProjections`) y `shadowService.js`.')
out('- Los días sin alimentación completa no aportan ingesta (nunca 0 kcal). V2 solo emite a 7 días; a 28 y 84 días el modelo nuevo se compara con la constante.')
out('- **No está conectado a ninguna pantalla ni se guarda automáticamente.** Falta decidir dónde y cuándo se llama a `prepareShadowForecast` + `saveShadowForecast`.')
out('- Pruebas: `npm run test:shadow` y `supabase/tests/shadow_forecast_security.sql` (Postgres desechable con migraciones hasta la 27).')
out()
out('## 5. Decisiones pendientes de la persona responsable')
out()
out('1. Confirmar la tolerancia de no empeoramiento en DIETFITS (propuesta: 0,2 kg) y que el criterio de 0,2 kg a 7 días sea el adecuado para adoptar.')
out('2. Dónde y cuándo se guarda el registro de sombra (p. ej. al abrir la proyección, una vez por semana) y si se requiere un aviso en la política de datos.')
out('3. Confirmar el tope relativo de 35 % del desvío calibrado en lugar del ±200 kcal absoluto.')
out('4. Confirmar los pisos calóricos (1500/1200 kcal) y el rango de edad 19–59.')
out('5. Verificar las constantes de Hall/Forbes; hasta entonces, ninguna conclusión de este documento es validación fisiológica.')
writeFileSync(join(here, '..', '..', 'docs', 'modelo', 'VALIDACION.md'), L.join('\n') + '\n')
console.error('Escrito docs/modelo/VALIDACION.md')
