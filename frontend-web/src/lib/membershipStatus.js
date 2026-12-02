


export function daysUntil(dateStr) {
  if (!dateStr) return null
  const end = new Date(dateStr)
  if (Number.isNaN(end.getTime())) return null
  return Math.ceil((end.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
}







export function getMembershipStatus(dateStr) {
  const d = daysUntil(dateStr)
  if (d === null || d <= 0) return { key: 'vencida', label: 'Vencida' }
  if (d <= 5) return { key: 'por_vencer', label: 'Por vencer' }
  return { key: 'activa', label: 'Activa' }
}