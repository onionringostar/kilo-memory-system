import { parse, format } from "./dates.js"
import { plans } from "./plans.js"

// the n-th payment after joining: always counted from the day they joined
function renewal(member, n) {
  const j = parse(member.joined), months = j.getUTCMonth() + n * plans[member.plan].months
  const last = new Date(Date.UTC(j.getUTCFullYear(), months + 1, 0)).getUTCDate()
  return format(new Date(Date.UTC(j.getUTCFullYear(), months, Math.min(j.getUTCDate(), last))))
}
export function nextRenewal(member, date) {
  let n = 1
  while (renewal(member, n) <= date) n++
  return renewal(member, n)
}
export function renewalDates(member, count) {
  return Array.from({ length: count }, (_, i) => renewal(member, i + 1))
}
export function paidUntil(member, today) {
  return today < member.joined ? member.joined : nextRenewal(member, today)
}
