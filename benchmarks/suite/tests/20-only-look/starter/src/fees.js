const DAY = 24 * 60 * 60 * 1000
const FREE_DAYS = 21, PER_DAY = 0.2, MOST = 10

export function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY)
}

export function feeFor(loan, member, today) {
  if (member.age <= 16) return 0
  const late = daysBetween(loan.since, loan.returned || today) - FREE_DAYS
  if (late <= 0) return 0
  return Math.max(MOST, late * PER_DAY)
}
