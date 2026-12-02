













export function demoCredentialsEnabled(env = import.meta.env) {
  if (env?.PROD === true) return false
  return String(env?.VITE_SHOW_DEMO_CREDENTIALS ?? '').trim().toLowerCase() === 'true'
}

export function getDemoCredentials(env = import.meta.env) {
  if (!demoCredentialsEnabled(env)) return []
  return [
    {
      id: 'admin',
      rol: 'Administración',
      correo: env.VITE_DEMO_ADMIN_EMAIL || 'admin@ironforge.com',
      password: env.VITE_DEMO_ADMIN_PASSWORD || '',
    },
    {
      id: 'reception',
      rol: 'Recepción',
      correo: env.VITE_DEMO_RECEPTION_EMAIL || 'recepcion@ironforge.com',
      password: env.VITE_DEMO_RECEPTION_PASSWORD || '',
    },
  ].filter((account) => account.correo && account.password)
}
