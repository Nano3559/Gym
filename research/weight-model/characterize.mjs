// Resumen del propio simulador (no de los métodos): sirve para comprobar que la
// población virtual se comporta como se declara y para acotar sus errores.
export function characterize(user) {
  const acc = { users: 1, days: user.day.length, weighed: 0, eligible: 0, meals: 0,
    app: { n: 0, sum: 0, sumsq: 0 }, logged: { n: 0, sum: 0, sumsq: 0 }, water: { n: 0, sum: 0, sumsq: 0 },
    change: user.trueWeight.at(-1) - user.trueWeight[0], weeklyAbs: 0 }
  const add = (a, x) => { a.n++; a.sum += x; a.sumsq += x * x }
  for (let i = 0; i < user.day.length; i++) {
    if (user.observed[i] != null) acc.weighed++
    if (user.eligible[i]) acc.eligible++
    if (user.mealsComplete[i]) acc.meals++
    if (user.eligible[i]) add(acc.app, (user.appTotal[i] - user.EE[i]) / user.EE[i])
    if (user.mealsComplete[i]) add(acc.logged, (user.loggedIntake[i] - user.EI[i]) / user.EI[i])
    add(acc.water, (user.scaleWeight[i] - user.trueWeight[i]) / user.trueWeight[i])
  }
  for (let i = 7; i < user.day.length; i += 7) acc.weeklyAbs += Math.abs(user.trueWeight[i] - user.trueWeight[i - 7])
  acc.weeklyAbs /= Math.floor((user.day.length - 1) / 7)
  return { goal: user.goal, archetype: user.archetype, ...acc }
}

export function mergeCharacterization(list) {
  const total = { users: 0, days: 0, weighed: 0, eligible: 0, meals: 0, app: { n: 0, sum: 0, sumsq: 0 }, logged: { n: 0, sum: 0, sumsq: 0 }, water: { n: 0, sum: 0, sumsq: 0 }, byGoal: {}, byArchetype: {} }
  for (const c of list) {
    total.users += 1; total.days += c.days; total.weighed += c.weighed; total.eligible += c.eligible; total.meals += c.meals
    for (const k of ['app', 'logged', 'water']) for (const f of ['n', 'sum', 'sumsq']) total[k][f] += c[k][f]
    const g = (total.byGoal[c.goal] ||= { users: 0, change: 0, changeSq: 0, weeklyAbs: 0 })
    g.users++; g.change += c.change; g.changeSq += c.change ** 2; g.weeklyAbs += c.weeklyAbs
    const a = (total.byArchetype[c.archetype] ||= { users: 0, days: 0, weighed: 0, eligible: 0 })
    a.users++; a.days += c.days; a.weighed += c.weighed; a.eligible += c.eligible
  }
  const stat = (a) => ({ mean: a.sum / a.n, sd: Math.sqrt(Math.max(0, a.sumsq / a.n - (a.sum / a.n) ** 2)) })
  return {
    users: total.users,
    weighedDayFraction: total.weighed / total.days,
    mealsCompleteDayFraction: total.meals / total.days,
    eligibleDayFraction: total.eligible / total.days,
    appExpenditureRelativeError: stat(total.app),
    loggedIntakeRelativeError: stat(total.logged),
    scaleMinusTrueWeightRelative: stat(total.water),
    byGoal: Object.fromEntries(Object.entries(total.byGoal).sort(([x], [y]) => x.localeCompare(y)).map(([k, g]) => [k, {
      users: g.users, meanChangeKg: g.change / g.users,
      sdChangeKg: Math.sqrt(Math.max(0, g.changeSq / g.users - (g.change / g.users) ** 2)), meanAbsWeeklyChangeKg: g.weeklyAbs / g.users }])),
    byArchetype: Object.fromEntries(Object.entries(total.byArchetype).sort(([x], [y]) => x.localeCompare(y)).map(([k, a]) => [k, {
      users: a.users, weighedDayFraction: a.weighed / a.days, eligibleDayFraction: a.eligible / a.days }])),
  }
}
