










export const METHOD_KEYS = ['efectivo', 'qr', 'transferencia', 'tarjeta', 'yape_plin']

export const METHOD_NAMES = {
  efectivo: 'Efectivo',
  qr: 'QR',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
  yape_plin: 'Yape/Plin',
}


export const STAFF_ROLES = ['admin', 'reception', 'trainer']



export const STAFF_FALLBACK_EMAILS = ['admin@ironforge.com', 'recepcion@ironforge.com']

export const EMPTY_METHOD_VALUES = () =>
  Object.fromEntries(METHOD_KEYS.map((method) => [method, 0]))


export function emptyReportValues() {
  return {
    payments: [],
    ingresosPorMembresias: null,
    ingresosPOS: null,
    ingresosTotal: null,
    methodCountsMembresias: EMPTY_METHOD_VALUES(),
    methodCountsPOS: EMPTY_METHOD_VALUES(),
    methodTotalsMembresias: EMPTY_METHOD_VALUES(),
    methodTotalsPOS: EMPTY_METHOD_VALUES(),
    activas: null,
    vencidas: null,
    totalClientes: null,
  }
}

export function aggregateIncomes(payments = [], posSales = []) {
  const methodCountsMembresias = EMPTY_METHOD_VALUES()
  const methodCountsPOS = EMPTY_METHOD_VALUES()
  const methodTotalsMembresias = EMPTY_METHOD_VALUES()
  const methodTotalsPOS = EMPTY_METHOD_VALUES()

  let ingresosPorMembresias = 0
  for (const payment of payments) {
    const amount = Number(payment?.monto) || 0
    ingresosPorMembresias += amount
    const method = payment?.metodo_pago
    if (METHOD_KEYS.includes(method)) {
      methodCountsMembresias[method] += 1
      methodTotalsMembresias[method] += amount
    }
  }

  let ingresosPOS = 0
  for (const sale of posSales) {
    const amount = Number(sale?.total) || 0
    ingresosPOS += amount
    const method = sale?.metodo_pago
    if (METHOD_KEYS.includes(method)) {
      methodCountsPOS[method] += 1
      methodTotalsPOS[method] += amount
    }
  }

  return {
    ingresosPorMembresias,
    ingresosPOS,
    ingresosTotal: ingresosPorMembresias + ingresosPOS,
    methodCountsMembresias,
    methodCountsPOS,
    methodTotalsMembresias,
    methodTotalsPOS,
  }
}





export function computeClientIndicators({
  memberships = [],
  profiles = [],
  excludedUserIds = [],
  excludedEmails = [],
} = {}) {
  const excludedIds = new Set(excludedUserIds.filter(Boolean))
  const excludedEmailSet = new Set(
    excludedEmails.filter(Boolean).map((email) => String(email).trim().toLowerCase()),
  )

  const clientProfiles = profiles.filter((profile) => {
    if (!profile) return false
    if (excludedIds.has(profile.id)) return false
    const email = String(profile.email || '').trim().toLowerCase()
    if (email && excludedEmailSet.has(email)) return false
    return true
  })

  const clientIds = new Set(clientProfiles.map((profile) => profile.id))

  
  
  const statesByUser = new Map()
  for (const membership of memberships) {
    if (!membership) continue
    if (!clientIds.has(membership.user_id)) continue
    let states = statesByUser.get(membership.user_id)
    if (!states) {
      states = new Set()
      statesByUser.set(membership.user_id, states)
    }
    states.add(membership.estado)
  }

  let activas = 0
  let vencidas = 0
  for (const states of statesByUser.values()) {
    const hasActiveOrPending = states.has('activa') || states.has('por_vencer')
    if (hasActiveOrPending) {
      
      activas += 1
    } else if (states.has('vencida')) {
      vencidas += 1
    }
  }

  return {
    totalClientes: clientProfiles.length,
    activas,
    vencidas,
  }
}

export function buildReportData({
  payments = [],
  posSales = [],
  memberships = [],
  profiles = [],
  excludedUserIds = [],
  excludedEmails = STAFF_FALLBACK_EMAILS,
} = {}) {
  return {
    ...aggregateIncomes(payments, posSales),
    ...computeClientIndicators({ memberships, profiles, excludedUserIds, excludedEmails }),
  }
}


export function fmtInt(value) {
  if (value == null || Number.isNaN(Number(value))) return '—'
  return String(Math.round(Number(value))).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

export function fmtMoney(value) {
  if (value == null || Number.isNaN(Number(value))) return '—'
  return `${fmtInt(value)} Bs.`
}
