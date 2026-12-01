







export const ADMIN_ROLE = 'admin'





export function isAdminUser(user) {
  return user?.app_metadata?.gym_role === ADMIN_ROLE
}
