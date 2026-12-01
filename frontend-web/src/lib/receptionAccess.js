// Acceso restringido al Panel de Recepción (Módulo 6).
// Solo la cuenta de recepción autorizada puede abrir el panel de administración.
//
// La fuente principal de rol es app_metadata.gym_role, que se asigna al crear
// usuarios vía Edge Function manage-staff o manualmente en Supabase Auth.
// El rol JWT genérico (user.role, normalmente 'authenticated') NUNCA debe
// usarse como sustituto del rol funcional del gimnasio.

export const RECEPTION_EMAIL = 'recepcion@ironforge.com'
export const RECEPTION_ROLES = ['reception', 'trainer']

// Determina si un usuario autenticado es la cuenta de Recepción o Trainer.
// La única fuente autorizada es app_metadata.gym_role.
// El claim JWT genérico ('authenticated'), el correo electrónico y
// cualquier otro campo de user_metadata nunca se usan como sustituto.
export function isReceptionUser(user) {
  const gymRole = user?.app_metadata?.gym_role
  return RECEPTION_ROLES.includes(gymRole)
}