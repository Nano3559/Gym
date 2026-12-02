import { useMemo, useState } from 'react'
import {
  MODEL_VERSION,
  DATASET_INFO,
  MODEL_OPTIONS,
  GOAL_OPTIONS,
  buildFeatureVector,
  predictMonthlyRate,
  estimateMonths,
  buildTrajectory,
  modelSummary,
  radiusFor,
  predictiveModel,
} from '../lib/bodyCompositionModel.js'

const control = 'min-h-12 rounded-xl border border-line bg-card px-3 text-white'
const card = 'space-y-3 rounded-2xl border border-line bg-card p-5'
const label = 'grid gap-1 text-sm text-muted'

const initial = {
  sex: 'female',
  diet: 'balanced',
  bmi: '28',
  kcal: '2100',
  protein: '90',
  carbs: '220',
  fat: '70',
  activity: '30',
  bodyFatPct: '32',
  observedRateKgWeek: '0.35',
  goalId: 'weightLossRate',
  amount: '6',
  modelId: 'ridge',
}

const num = (value) => Number(value)

export default function PredictiveModelDemo() {
  const [form, setForm] = useState(initial)
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }))

  const profile = useMemo(() => ({
    sex: form.sex,
    diet: form.diet,
    bmi: num(form.bmi),
    kcal: num(form.kcal),
    protein: num(form.protein),
    carbs: num(form.carbs),
    fat: num(form.fat),
    activity: num(form.activity),
    bodyFatPct: num(form.bodyFatPct),
  }), [form])

  const current = useMemo(() => {
    const prediction = predictMonthlyRate({
      goalId: form.goalId,
      modelId: form.modelId,
      profile,
      observedRateKgWeek: num(form.observedRateKgWeek),
    })
    const timing = prediction.rate === null
      ? { months: null, reason: prediction.reason }
      : estimateMonths({
        rate: prediction.rate,
        amount: num(form.amount),
        radius: radiusFor(form.goalId, form.modelId),
      })
    return {
      prediction,
      timing,
      trajectory: buildTrajectory(prediction.rate, timing.months),
      summary: modelSummary(form.goalId, form.modelId),
      features: buildFeatureVector(profile, form.goalId),
    }
  }, [form, profile])

  const comparison = useMemo(() => ['ridge', 'mlp', 'baseline'].map((modelId) => {
    const prediction = predictMonthlyRate({ goalId: form.goalId, modelId, profile })
    const timing = prediction.rate === null
      ? { months: null }
      : estimateMonths({ rate: prediction.rate, amount: num(form.amount) })
    return { modelId, rate: prediction.rate, months: timing.months, summary: modelSummary(form.goalId, modelId) }
  }), [form.goalId, form.amount, profile])

  const goal = GOAL_OPTIONS.find((option) => option.id === form.goalId)
  const maxChange = Math.max(1, ...current.trajectory.map((point) => Math.abs(point.changeKg)))
  const points = current.trajectory.map((point, i) => {
    const x = current.trajectory.length === 1 ? 0 : (i / (current.trajectory.length - 1)) * 280
    const y = 90 - (point.changeKg / maxChange) * 70
    return `${x},${y}`
  }).join(' ')

  return <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 text-white">
    <header className="space-y-3">
      <p className="font-bold text-accent">IRONFORGE · MODELO PREDICTIVO DOCENTE</p>
      <h1 className="text-3xl font-bold">¿En cuántos meses alcanzarías tu objetivo?</h1>
      <p className="rounded-xl border border-amber-500/50 p-4 text-amber-200">
        Demostración académica con datos del estudio DIETFITS. El dataset crudo NO está en el repositorio: solo se versionan coeficientes y métricas. No es diagnóstico médico ni una promesa de fecha. El modelo poblacional tiene poder predictivo limitado (R² bajo); compáralo con tu ritmo de seguimiento real.
      </p>
      <div className="flex flex-wrap gap-3">
        <a className={`${control} inline-flex items-center`} href="/">Volver a la aplicación</a>
        <a className={`${control} inline-flex items-center`} href="/?demo=hito4">Ver demo de seguimiento</a>
        <button className={control} onClick={() => setForm(initial)}>Restablecer valores</button>
      </div>
    </header>

    <section className={card}>
      <h2 className="text-xl font-bold">1. Tu perfil y tus hábitos</h2>
      <p className="text-sm text-muted">Estos valores alimentan las variables del modelo. Muévelos para ver cómo responde la predicción.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className={label}>Sexo
          <select className={control} value={form.sex} onChange={(e) => set('sex', e.target.value)}>
            <option value="female">Mujer</option><option value="male">Hombre</option>
          </select>
        </label>
        <label className={label}>Dieta
          <select className={control} value={form.diet} onChange={(e) => set('diet', e.target.value)}>
            <option value="balanced">Equilibrada</option><option value="lowCarb">Baja en carbohidratos</option>
          </select>
        </label>
        <label className={label}>IMC (kg/m²)
          <input className={control} type="number" min="15" max="60" step="0.1" value={form.bmi} onChange={(e) => set('bmi', e.target.value)} />
        </label>
        <label className={label}>Ingesta (kcal/día)
          <input className={control} type="number" min="400" max="5000" step="50" value={form.kcal} onChange={(e) => set('kcal', e.target.value)} />
        </label>
        <label className={label}>Proteínas (g/día)
          <input className={control} type="number" min="10" max="300" step="5" value={form.protein} onChange={(e) => set('protein', e.target.value)} />
        </label>
        <label className={label}>Carbohidratos (g/día)
          <input className={control} type="number" min="5" max="600" step="5" value={form.carbs} onChange={(e) => set('carbs', e.target.value)} />
        </label>
        <label className={label}>Grasas (g/día)
          <input className={control} type="number" min="5" max="300" step="5" value={form.fat} onChange={(e) => set('fat', e.target.value)} />
        </label>
        <label className={label}>Gasto por actividad (kcal/kg/día)
          <input className={control} type="number" min="20" max="80" step="1" value={form.activity} onChange={(e) => set('activity', e.target.value)} />
        </label>
        <label className={label}>Grasa corporal (%)
          <input className={control} type="number" min="5" max="70" step="0.5" value={form.bodyFatPct} onChange={(e) => set('bodyFatPct', e.target.value)} />
        </label>
      </div>
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">2. Objetivo y modelo</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>Aspiración
          <select className={control} value={form.goalId} onChange={(e) => set('goalId', e.target.value)}>
            {GOAL_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
        <label className={label}>Cantidad objetivo (kg)
          <input className={control} type="number" min="0.5" max="60" step="0.5" value={form.amount} onChange={(e) => set('amount', e.target.value)} />
        </label>
      </div>
      <label className={label}>Modelo
        <select className={control} value={form.modelId} onChange={(e) => set('modelId', e.target.value)}>
          {MODEL_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
      </label>
      <p className="text-sm text-muted">{MODEL_OPTIONS.find((option) => option.id === form.modelId)?.detail}</p>
      {form.modelId === 'tracking' && (
        <label className={label}>Ritmo observado en tu seguimiento (kg/semana, positivo = avanzar)
          <input className={control} type="number" min="-2" max="2" step="0.05" value={form.observedRateKgWeek} onChange={(e) => set('observedRateKgWeek', e.target.value)} />
        </label>
      )}
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">3. Respuesta del modelo</h2>
      {current.prediction.rate === null
        ? <p role="alert" className="text-red-300">{current.prediction.reason}</p>
        : <>
          <p>Ritmo estimado: <strong>{current.prediction.rate} kg/mes</strong> ({goal?.label}).</p>
          {current.timing.months === null
            ? <p role="alert" className="text-amber-200">{current.timing.reason}</p>
            : <p className="text-lg">Tiempo estimado para {form.amount} kg: <strong className="text-accent">{current.timing.months} meses</strong>{current.timing.capped ? ' (límite de la demo)' : ''}.</p>}
          {current.timing.lowMonths !== null && current.timing.lowMonths !== undefined && (
            <p className="text-sm text-muted">Banda de calibración 90%: {current.timing.lowMonths} a {current.timing.bandCapped ? `más de ${current.timing.highMonths}` : current.timing.highMonths} meses. No es un intervalo de confianza clínico.</p>
          )}
          {current.summary && (
            <p className="text-sm text-muted">Modelo {current.summary.label} · MAE en test {current.summary.mae ?? 'n/a'} kg · R² {current.summary.r2 ?? 'n/a'} · n={current.summary.nTest ?? 'n/a'}. Un R² cercano a 0 significa que el perfil apenas explica la variación individual.</p>
          )}
          {current.trajectory.length > 0 && (
            <div className="space-y-2">
              <svg viewBox="0 0 300 100" role="img" aria-label="Trayectoria mensual estimada" className="h-32 w-full rounded-xl border border-line bg-surface">
                <polyline fill="none" stroke="#ff4d00" strokeWidth="3" points={points} />
              </svg>
              <table className="w-full text-left text-sm">
                <thead><tr><th scope="col">Mes</th><th scope="col">Cambio acumulado</th></tr></thead>
                <tbody>{current.trajectory.map((point) => <tr key={point.month}><td>{point.month}</td><td>{point.changeKg} kg</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </>}
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">4. Comparación de modelos</h2>
      <p className="text-sm text-muted">Misma meta, mismo perfil. La referencia poblacional es el punto de partida que cualquier modelo debería superar.</p>
      <div className="overflow-auto">
        <table className="w-full text-left text-sm">
          <thead><tr><th scope="col">Modelo</th><th scope="col">Ritmo (kg/mes)</th><th scope="col">Meses</th><th scope="col">MAE test</th><th scope="col">R² test</th></tr></thead>
          <tbody>{comparison.map((row) => <tr key={row.modelId} className={row.modelId === form.modelId ? 'text-accent' : ''}>
            <td>{row.summary?.label ?? row.modelId}</td>
            <td>{row.rate ?? 'No disponible'}</td>
            <td>{row.months ?? 'No estimable'}</td>
            <td>{row.summary?.mae ?? 'n/a'}</td>
            <td>{row.summary?.r2 ?? 'n/a'}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>

    <section className={card}>
      <h2 className="text-xl font-bold">5. Trazabilidad</h2>
      <p>Versión del modelo: {MODEL_VERSION}. Semilla: {predictiveModel.seed}. División por participante: {Math.round(predictiveModel.split.train * 100)}% entrenamiento, {Math.round(predictiveModel.split.validation * 100)}% validación, {Math.round(predictiveModel.split.calibration * 100)}% calibración, {Math.round(predictiveModel.split.test * 100)}% prueba.</p>
      <p>Dataset: {DATASET_INFO.name} · {DATASET_INFO.participants} participantes · {DATASET_INFO.rows} filas · SHA-256 {DATASET_INFO.sha256.slice(0, 16)}…</p>
      <ul className="list-disc pl-5 text-sm text-muted">{predictiveModel.caveats.map((note) => <li key={note}>{note}</li>)}</ul>
    </section>
  </main>
}
