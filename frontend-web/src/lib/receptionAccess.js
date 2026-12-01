







export const RECEPTION_ROLES = ['reception', 'trainer']




export function isReceptionUser(user) {
  const gymRole = user?.app_metadata?.gym_role
  return Boolean(gymRole) && RECEPTION_ROLES.includes(gymRole)
}
