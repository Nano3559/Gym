





export const DEFAULT_STAFF_ROLE = 'member'

export function gymRoleOf(user) {
  return user?.app_metadata?.gym_role || user?.app_metadata?.role
}



export function buildCurrentUser(authUser, profile) {
  if (!authUser) return null
  const role = gymRoleOf(authUser)
  return {
    id: authUser.id,
    email: authUser.email,
    role: role || undefined,
    app_metadata: authUser.app_metadata,
    ...(profile || {}),
    nombre: profile?.nombre || 'Cliente',
  }
}


export function staffRoleOf(user) {
  return user?.role || DEFAULT_STAFF_ROLE
}
