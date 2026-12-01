










import {
  addDays,
  buildMovements,
  centsToAmount,
  currentMonthBounds,
  filterMovementsByPeriod,
  summarizeMovements,
} from './financeMetrics.js'



export function previousMonthBounds(now = new Date()) {
  const current = currentMonthBounds(now)
  if (!current.from) return { from: '', to: '' }
  const lastDay = addDays(current.from, -1)
  if (!lastDay) return { from: '', to: '' }
  const [year, month] = lastDay.split('-')
  return { from: `${year}-${month}-01`, to: lastDay }
}



export function summarizeFinancePeriod({
  payments = [],
  posSales = [],
  expenses = [],
  from = '',
  to = '',
} = {}) {
  const movements = filterMovementsByPeriod(
    buildMovements({ payments, posSales, expenses }),
    from,
    to,
  )
  const totals = summarizeMovements(movements)
  return {
    membershipCents: totals.membershipCents,
    posCents: totals.posCents,
    incomeCents: totals.incomeCents,
    expenseCents: totals.expenseCents,
    netCents: totals.netCents,
    count: totals.count,
    income: centsToAmount(totals.incomeCents),
    expenses: centsToAmount(totals.expenseCents),
    net: centsToAmount(totals.netCents),
  }
}

function centsOrNull(summary, key) {
  if (!summary || !Number.isFinite(summary[key])) return null
  return summary[key]
}

function amountOrNull(summary, key) {
  const cents = centsOrNull(summary, key)
  return cents == null ? null : centsToAmount(cents)
}




export function buildDashboardFinanceSnapshot({ current = null, previous = null } = {}) {
  return {
    currentIncomeCents: centsOrNull(current, 'incomeCents'),
    previousIncomeCents: centsOrNull(previous, 'incomeCents'),
    currentExpenseCents: centsOrNull(current, 'expenseCents'),
    previousExpenseCents: centsOrNull(previous, 'expenseCents'),
    currentNetCents: centsOrNull(current, 'netCents'),
    previousNetCents: centsOrNull(previous, 'netCents'),
    currentIncome: amountOrNull(current, 'incomeCents'),
    previousIncome: amountOrNull(previous, 'incomeCents'),
    currentExpenses: amountOrNull(current, 'expenseCents'),
    previousExpenses: amountOrNull(previous, 'expenseCents'),
    currentNet: amountOrNull(current, 'netCents'),
    previousNet: amountOrNull(previous, 'netCents'),
  }
}
