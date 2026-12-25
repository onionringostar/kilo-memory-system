const HOUR = 200, DAY_MAX = 1200, FREE = 20, LOST = 2500, DAY = 24 * 60

export function fee(minutes, { lost = false, resident = false } = {}) {
  let cents
  if (lost) cents = LOST
  else if (minutes <= FREE) cents = 0
  else {
    const days = Math.floor(minutes / DAY)
    const rest = minutes % DAY
    cents = days * DAY_MAX + Math.min(DAY_MAX, Math.floor(rest / 60) * HOUR)
  }
  return resident ? cents / 2 : cents
}
