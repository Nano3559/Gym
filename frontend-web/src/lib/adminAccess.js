// Acceso restringido al Panel Administrativo y Dashboard de Métricas (Módulo 7).
// Solo la cuenta de administrador autorizada puede abrir el panel de admin.
//
// La fuente principal de rol es app_metadata.gym_role, que se asigna al crear
// usuarios vía Edge Function manage-staff o manualmente en Supabase Auth.
// El rol JWT genérico (user.role, normalmente 'authenticated') NUNCA debe
// usarse como sustituto del rol funcional del gimnasio.

export const ADMIN_ROLE = 'admin'

// Determina si un usuario autenticado es la cuenta de Administración.
// La única fuente autorizada es app_metadata.gym_role.
// El claim JWT genérico ('authenticated'), el correo electrónico y
// cualquier otro campo de user_metadata nunca se usan como sustituto.
export function isAdminUser(user) {
  const gymRole = user?.app_metadata?.gym_role
  return gymRole === ADMIN_ROLE
}