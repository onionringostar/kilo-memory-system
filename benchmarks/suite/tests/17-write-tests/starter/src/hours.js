export function toMinutes(text) {
  const m = /^(\d\d):(\d\d)$/.exec(text)
  const minutes = m ? Number(m[1]) * 60 + Number(m[2]) : NaN
  if (!m || Number(m[2]) > 59 || minutes > 24 * 60) throw new RangeError("not a time: " + text)
  return minutes
}

export function toText(minutes) {
  return String(Math.floor(minutes / 60)).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0")
}

export function merge(hours) {
  const sorted = hours.map(([a, b]) => [toMinutes(a), toMinutes(b)]).sort((x, y) => x[0] - y[0])
  const out = []
  for (const [from, to] of sorted) {
    const last = out[out.length - 1]
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else out.push([from, to])
  }
  return out.map(([a, b]) => [toText(a), toText(b)])
}

export function isOpen(plan, day, time) {
  const now = toMinutes(time)
  for (const [a, b] of plan[day] ?? []) {
    const from = toMinutes(a), to = toMinutes(b)
    if (to <= from ? now >= from : now >= from && now < to) return true
  }
  const before = (day + 6) % 7
  for (const [a, b] of plan[before] ?? []) {
    const from = toMinutes(a), to = toMinutes(b)
    if (to <= from && now < to) return true
  }
  return false
}

export function nextOpening(plan, day, time) {
  const now = toMinutes(time)
  for (let i = 0; i <= 7; i++) {
    const d = (day + i) % 7
    const starts = (plan[d] ?? []).map(([a]) => toMinutes(a)).filter(t => i === 0 ? t >= now : i < 7 || t < now)
    if (starts.length) return { day: d, time: toText(Math.min(...starts)) }
  }
  return null
}
