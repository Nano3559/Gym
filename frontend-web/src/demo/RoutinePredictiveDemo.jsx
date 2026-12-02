// Demostración del modelo predictivo basado en RUTINAS + ALIMENTACIÓN de la app.
// Archivo nuevo: la demo anterior DIETFITS se conserva como evidencia descartada.
import { useEffect, useMemo, useState } from 'react'
import {
  DEFAULT_PLAN,
  GOALS,
  compareScenarios,
  createRoutinePredictiveData,
  predictPlan,
  trainFromData,
} from './routinePredictiveData.js'
import { MODEL_VERSION, FEATURES } from '../lib/clientPredictiveModel.js'
import { isSupabaseConfigured, supabase } from '../lib/supabase.js'
import { fetchPersonalTracking, trainPersonalModel, planFromPersonalData } from '../lib/personalPredictiveData.js'

const control = 'min-h-11 rounded-xl border border-line bg-card px-3 text-white'
const card = 'space-y-3 rounded-2xl border border-line bg-card p-5'
const label = 'grid gap-1 text-sm text-muted'
const DEMO_NOW = Date.UTC(2026, 10, 17, 12)
const FEATURE_LABELS = {
  deficit100kcal: 'Déficit (cada 100 kcal/día)',
  strengthHours: 'Fuerza (horas/semana)',
  strengthTons: 'Volumen (toneladas/semana)',
  proteinPerKg: 'Proteína (g/kg)',
  adherence: 'Adherencia (0–1)',
}

const initial = { ...DEFAULT_PLAN }

export default function RoutinePredictiveDemo({ personal: personalProp = null }) {
  const [form, setForm] = useState(initial)
  const [personal, setPersonal] = useState(personalProp)
  const [usePersonal, setUsePersonal] = useState(true)
  const [loadingPersonal, setLoadingPersonal] = useState(
    Boolean(!personalProp && isSupabaseConfigured && supabase),
  )
  const [personalNotice, setPersonalNotice] = useState(null)
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }))

  // La ruta ?demo=predictivo vive fuera de App, así que la sesión se lee
  // directamente del cliente de Supabase. Si no hay datos suficientes, la demo
  // sigue funcionando con sus datos ficticios y así se explica en pantalla.
  useEffect(() => {
    if (personalProp || !isSupabaseConfigured || !supabase) return undefined
    let cancelled = false
    fetchPersonalTracking(supabase)
      .then((result) => {
        if (cancelled) return
        if (!result.ready) {
          setPersonalNotice(result.reason)
          return
        }
        const trained = trainPersonalModel(result.data)
        if (!trained.ready) {
          setPersonalNotice(trained.reason)
          return
        }
        const plan = planFromPersonalData(result.data, trained, initial)
        setPersonal({ data: result.data, fitted: trained, plan, weeks: trained.rows.length })
        setForm(plan)
      })
      .catch((error) => { if (!cancelled) setPersonalNotice(error.message) })
      .finally(() => { if (!cancelled) setLoadingPersonal(false) })
    return () => { cancelled = true }
  }, [personalProp])

  const activePersonal = personal && usePersonal ? personal : null
  const fitted = useMemo(
    () => activePersonal ? activePersonal.fitted : trainFromData(createRoutinePredictiveData(DEMO_NOW)),
    [activePersonal],
  )
  const current = useMemo(() => predictPlan(fitted.data, fitted, form), [fitted, form])
  const scenarios = useMemo(() => compareScenarios(fitted.data, fitted, form), [fitted, form])

  const maxChange = Math.max(1, ...current.trajectory.map((point) => Math.abs(point.changeKg)))
  const points = current.trajectory.map((point, i) => {
    const x = current.trajectory.length === 1 ? 0 : (i / (current.trajectory.length - 1)) * 280
    const y = 90 - (point.changeKg / maxChange) * 70
    return `${x},${y}`
  }).join(' ')

  const tip = Number(form.strengthSessions) === 0
    ? 'Añadir 2 o 3 sesiones de fuerza por semana ayuda a cuidar tu masa magra.'
    : Number(form.proteinPerKg) < 1.2
      ? 'Subir la proteína a 1,2–1,6 g/kg ayuda a retener masa magra.'
      : 'Mantén el plan y vuelve a estimar tu meta cada 4 semanas.'

  return <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 text-white">
    <header className="space-y-3">
      <p className="font-bold text-accent">IRONFORGE · TU META</p>
      <h1 className="text-3xl font-bold">¿En cuántos meses llegarías a tu objetivo?</h1>
      <p className="text-muted">{activePersonal
        ? 'Con tus comidas, tu proteína y tus rutinas registradas. Estimación orientativa, no una fecha garantizada.'
        : 'Con tu alimentación y tus rutinas. Solo necesitamos unos datos. Estimación orientativa con datos ficticios, no una fecha garantizada.'}</p>
      {loadingPersonal && <p role="status" className="rounded-xl border border-line p-3 text-sm text-muted">Buscando tus comidas y rutinas registradas…</p>}
      {personal && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-accent/40 bg-accent/10 p-3 text-sm">
        <span>{activePersonal
          ? <>Usando <strong>tu seguimiento real</strong>: {personal.weeks} semanas observadas y {fitted.currentWeight} kg registrados.</>
          : <>Viendo <strong>datos de ejemplo</strong>. Tienes {personal.weeks} semanas tuyas disponibles.</>}</span>
        <button className={control} onClick={() => setUsePersonal((value) => !value)}>
          {usePersonal ? 'Ver con datos de ejemplo' : 'Volver a mis datos'}
        </button>
      </div>}
      {personalNotice && !personal && <p className="rounded-xl border border-line p-3 text-sm text-amber-200">No hay suficientes datos tuyos todavía: {personalNotice} Mostramos la demostración con datos ficticios.</p>}
      <div className="flex flex-wrap gap-3">
        <a className={`${control} inline-flex items-center`} href="/">Volver a la aplicación</a>
        <button className={control} onClick={() => setForm(activePersonal?.plan ?? initial)}>Empezar de nuevo</button>
      </div>
    </header>

    <section className={card}>
      <h2 className="text-xl font-bold">Cuéntanos tu plan</h2>
      <p className="text-sm text-muted">{activePersonal ? 'Peso actual registrado' : 'Peso actual de ejemplo'}: {fitted.currentWeight} kg.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>Ingesta diaria (kcal)
          <input className={control} type="number" min="800" max="5000" step="50" value={form.intakeKcal} onChange={(e) => set('intakeKcal', e.target.value)} />
        </label>
        <label className={label}>Sesiones de fuerza por semana
          <input className={control} type="number" min="0" max="7" step="1" value={form.strengthSessions} onChange={(e) => set('strengthSessions', e.target.value)} />
        </label>
        <label className={label}>Proteína (g por kg de peso)
          <input className={control} type="number" min="0.6" max="2.5" step="0.1" value={form.proteinPerKg} onChange={(e) => set('proteinPerKg', e.target.value)} />
        </label>
        <label className={label}>Aspiración
          <select className={control} value={form.goalId} onChange={(e) => set('goalId', e.target.value)}>
            {GOALS.map((goal) => <option key={goal.id} value={goal.id}>{goal.label}</option>)}
          </select>
        </label>
        <label className={label}>Cantidad objetivo (kg)
          <input className={control} type="number" min="0.5" max="60" step="0.5" value={form.amountKg} onChange={(e) => set('amountKg', e.target.value)} />
        </label>
      </div>
      <details className="rounded-xl border border-line p-3 text-sm">
        <summary className="cursor-pointer text-muted">Ajustar minutos y cardio (opcional)</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={label}>Minutos por sesión de fuerza
            <input className={control} type="number" min="10" max="180" step="5" value={form.minutesPerStrength} onChange={(e) => set('minutesPerStrength', e.target.value)} />
          </label>
          <label className={label}>Sesiones de cardio por semana
            <input className={control} type="number" min="0" max="14" step="1" value={form.cardioSessions} onChange={(e) => set('cardioSessions', e.target.value)} />
          </label>
          <label className={label}>Minutos por sesión de cardio
            <input className={control} type="number" min="5" max="180" step="5" value={form.minutesPerCardio} onChange={(e) => set('minutesPerCardio', e.target.value)} />
          </label>
        </div>
      </details>
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">Tu estimación</h2>
      {current.error
        ? <p role="alert" className="text-red-300">{current.error}</p>
        : <>
          {current.timing.months === null
            ? <p role="alert" className="text-lg text-amber-200">{current.timing.reason}</p>
            : <p className="text-2xl">{current.goal.label.toLowerCase()} {form.amountKg} kg en <strong className="text-accent">{current.timing.months} meses</strong>{current.timing.capped ? ' o más' : ''}.</p>}
          <p className="text-sm text-muted">Ritmo estimado: {current.weeklyKgWeek} kg por semana con {Math.abs(current.deficitKcalDay)} kcal/día de {current.deficitKcalDay >= 0 ? 'déficit' : 'superávit'}.</p>
          <p className="rounded-xl border border-accent/40 bg-accent/10 p-3 text-sm text-amber-100">{tip}</p>
          {current.trajectory.length > 0 && (
            <details className="rounded-xl border border-line p-3 text-sm">
              <summary className="cursor-pointer text-muted">Ver evolución mes a mes</summary>
              <div className="mt-3 space-y-2">
                <svg viewBox="0 0 300 100" role="img" aria-label="Trayectoria mensual estimada" className="h-32 w-full rounded-xl border border-line bg-surface">
                  <polyline fill="none" stroke="#ff4d00" strokeWidth="3" points={points} />
                </svg>
                <div className="overflow-auto">
                  <table className="w-full text-left text-sm">
                    <thead><tr><th scope="col">Mes</th><th scope="col">Cambio acumulado</th></tr></thead>
                    <tbody>{current.trajectory.map((point) => <tr key={point.month}><td>{point.month}</td><td>{point.changeKg} kg</td></tr>)}</tbody>
                  </table>
                </div>
              </div>
            </details>
          )}
        </>}
    </section>

    <details className={`${card} text-sm`}>
      <summary className="cursor-pointer font-bold">Ver detalle técnico (para el docente)</summary>
      <section className={card}>
      <h2 className="text-xl font-bold">3. ¿Qué aporta cada palanca?</h2>
      <div className="overflow-auto">
        <table className="w-full text-left text-sm">
          <thead><tr><th scope="col">Escenario</th><th scope="col">Déficit kcal/día</th><th scope="col">Ritmo peso kg/sem</th><th scope="col">Grasa kg/mes</th><th scope="col">Masa magra kg/mes</th><th scope="col">Meses meta</th></tr></thead>
          <tbody>{scenarios.map((scenario) => <tr key={scenario.id}>
            <td>{scenario.label}</td>
            <td>{scenario.result.deficitKcalDay}</td>
            <td>{scenario.result.weeklyKgWeek}</td>
            <td>{scenario.result.partition.fat}</td>
            <td>{scenario.result.partition.lean}</td>
            <td>{scenario.result.timing.months ?? 'No estimable'}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="text-sm text-muted">Al quitar la fuerza baja el gasto (menos déficit) y la fracción de masa magra es peor en proporción. La regla de reparto es explicable: más proteína y más sesiones favorecen retener masa magra.</p>
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">4. Semanas observadas (etiquetas del entrenamiento)</h2>
      <div className="overflow-auto">
        <table className="w-full text-left text-sm">
          <thead><tr><th scope="col">Semana</th><th scope="col">Déficit kcal/día</th><th scope="col">Fuerza</th><th scope="col">Toneladas</th><th scope="col">Proteína g/kg</th><th scope="col">Adherencia</th><th scope="col">Cambio observado kg/sem</th></tr></thead>
          <tbody>{fitted.rows.map((row) => <tr key={row.week}>
            <td>{row.week}</td><td>{row.deficitKcalDay}</td><td>{row.strengthSessions}</td>
            <td>{row.strengthTons}</td><td>{row.proteinPerKg}</td><td>{row.adherence}</td><td>{row.observedKgWeek}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">5. Coeficientes aprendidos vs. prior fisiológico</h2>
      <div className="overflow-auto">
        <table className="w-full text-left text-sm">
          <thead><tr><th scope="col">Término</th><th scope="col">Aprendido</th><th scope="col">Prior</th><th scope="col">Significado</th></tr></thead>
          <tbody>{['intercept', ...FEATURES].map((name, i) => <tr key={name}>
            <td>{name === 'intercept' ? 'Intercepto' : FEATURE_LABELS[name]}</td>
            <td>{fitted.model.coefficients[i]}</td><td>{fitted.model.prior[i]}</td>
            <td className="text-muted">kg/semana por unidad</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="text-sm text-muted">El prior del déficit sale de 100 kcal/día × 7 días ÷ 7700 kcal/kg ≈ 0,0909 kg/semana. La regularización mantiene los coeficientes cerca de ese valor físico con pocas semanas registradas.</p>
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">6. Evaluación y trazabilidad</h2>
      <p>MAE entrenamiento <strong>{fitted.metrics.trainMae}</strong> · validación <strong>{fitted.metrics.validationMae}</strong> · prueba <strong>{fitted.metrics.testMae}</strong> kg/semana ({fitted.metrics.testWeeks} semanas de prueba). Referencia con solo el prior: {fitted.metrics.priorTestMae} kg/semana.</p>
      <p>División temporal: {fitted.split.train.length} semanas para entrenar, {fitted.split.validation.length} para validar y {fitted.split.test.length} para probar; nunca se mezclan semanas futuras en el entrenamiento.</p>
      <p>Versión: {MODEL_VERSION}. Entradas: déficit calculado por el balance de la app, horas y tonelaje de las series de `routine_sessions`, proteína de comidas confirmadas y días elegibles. Etiqueta: peso real observado entre el primer y el último día de cada semana.</p>
      <p className="text-muted">Fuente de los datos de esta ejecución: {activePersonal
        ? `registros propios (${activePersonal.weeks} semanas con pesajes, comidas confirmadas y sesiones; gasto recalculado con la fórmula de la app cuando no había snapshot guardado).`
        : 'serie ficticia determinista con la misma forma que los registros de la aplicación.'} Las semanas se descubren a partir de los pesajes disponibles; no se rellenan días sin comidas.</p>
      <ul className="list-disc pl-5 text-sm text-muted">
        <li>No es no supervisado: cada semana tiene una etiqueta numérica conocida.</li>
        <li>No es una red neuronal principal: con pocas semanas por cliente, Ridge con prior es más estable y auditable.</li>
        <li>La composición grasa/magra se reparte con una regla docente, no con DXA ni predicción clínica.</li>
        <li>El método de producción sigue siendo `observed-weekly-v2`; esto es una demostración.</li>
        <li>DIETFITS quedó como investigación descartada: entradas que el socio no conoce y R² ≈ 0.</li>
      </ul>
      </section>
    </details>
  </main>
}
