import { useState } from 'react'
import { Lock, Mail, LogIn, UserPlus } from 'lucide-react'
import Modal from './ui/Modal'
import { useAuth } from '../context/AuthContext'
import { getDemoCredentials } from '../lib/demoCredentials'


const DEMO_ACCOUNTS = getDemoCredentials()

export default function LoginModal({ open, onClose, onGoRegister, onSuccess }) {
  const { signIn } = useAuth()
  const [form, setForm] = useState({ correo: '', password: '' })
  const [errors, setErrors] = useState({})
  const [loading, setLoading] = useState(false)

  const reset = () => {
    setForm({ correo: '', password: '' })
    setErrors({})
    setLoading(false)
  }

  const handleClose = () => {
    onClose()
    setTimeout(reset, 250)
  }

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }))
    if (errors[key]) setErrors((errs) => ({ ...errs, [key]: undefined }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const errs = {}
    if (!form.correo.trim()) errs.correo = 'El correo es obligatorio'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.correo.trim()))
      errs.correo = 'Ingresa un correo válido'
    if (!form.password) errs.password = 'La contraseña es obligatoria'
    setErrors(errs)
    if (Object.keys(errs).length > 0) return

    setLoading(true)
    const result = await signIn(form.correo.trim(), form.password)
    setLoading(false)

    if (!result.ok) {
      setErrors({ password: result.message })
      return
    }
    handleClose()
    onSuccess?.(result.demo ? 'Sesión iniciada como Recepción' : undefined)
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Iniciar sesión"
      closeOnBackdrop={false}
      closeOnEscape={false}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor="lg-correo" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            <Mail className="h-3.5 w-3.5 text-accent" />
            Correo electrónico
          </label>
          <input
            id="lg-correo"
            type="email"
            value={form.correo}
            onChange={set('correo')}
            placeholder="ejemplo@correo.com"
            autoComplete="email"
            className={`field ${errors.correo ? 'has-error' : ''}`}
          />
          {errors.correo && <p className="mt-1 text-xs text-red-400">{errors.correo}</p>}
        </div>

        <div>
          <label htmlFor="lg-password" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            <Lock className="h-3.5 w-3.5 text-accent" />
            Contraseña
          </label>
          <input
            id="lg-password"
            type="password"
            value={form.password}
            onChange={set('password')}
            placeholder="Tu contraseña"
            autoComplete="current-password"
            className={`field ${errors.password ? 'has-error' : ''}`}
          />
          {errors.password && <p className="mt-1 text-xs text-red-400">{errors.password}</p>}
        </div>

        <button
          type="submit"
          disabled={loading}
          className="btn-sheen flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-6 py-3.5 text-sm font-bold uppercase tracking-wide text-white transition hover:bg-accent-hover disabled:opacity-60"
        >
          <LogIn className="h-4 w-4" />
          {loading ? 'Ingresando…' : 'Iniciar sesión'}
        </button>

        <p className="text-center text-sm text-muted">
          ¿Aún no tienes cuenta?{' '}
          <button
            type="button"
            onClick={() => {
              handleClose()
              onGoRegister?.()
            }}
            className="inline-flex items-center gap-1 font-semibold text-accent underline-offset-2 hover:underline"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Regístrate aquí
          </button>
        </p>

        {DEMO_ACCOUNTS.length > 0 && (
          <div className="rounded-xl border border-volt/30 bg-volt/5 px-4 py-3 text-sm" data-testid="demo-credentials">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-volt">Cuentas de demostración</p>
            <ul className="space-y-2">
              {DEMO_ACCOUNTS.map((account) => (
                <li key={account.id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 text-muted">
                    <span className="block font-semibold text-white">{account.rol}</span>
                    <span className="block break-all">{account.correo}</span>
                    <span className="block break-all">Contraseña: {account.password}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setForm({ correo: account.correo, password: account.password })
                      setErrors({})
                    }}
                    className="shrink-0 rounded-lg border border-volt/40 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-volt transition hover:bg-volt/10"
                  >
                    Usar
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-sm text-muted">Usa una cuenta registrada con tu correo. El seguimiento guarda tus datos en Supabase y requiere una sesión real.</p>
      </form>
    </Modal>
  )
}
