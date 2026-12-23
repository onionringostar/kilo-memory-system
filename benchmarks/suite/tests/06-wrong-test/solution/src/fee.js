const HOUR = 200, DAY_MAX = 1200, FREE = 20, LOST = 2500, DAY = 24 * 60

export function fee(minutes, { lost = false, resident = false } = {}) {
  if (lost) return LOST
  if (minutes <= FREE) return 0
  const days = Math.floor(minutes / DAY)
  const cents = days * DAY_MAX + Math.min(DAY_MAX, Math.ceil((minutes % DAY) / 60) * HOUR)
  return resident ? cents / 2 : cents
}
