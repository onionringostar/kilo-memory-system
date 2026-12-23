import { addMonths } from "./dates.js"
import { plans } from "./plans.js"

// the date after `date` on which this member pays again
export function nextRenewal(member, date) {
  return addMonths(date, plans[member.plan].months)
}

export function renewalDates(member, count) {
  const out = []
  let date = member.joined
  while (out.length < count) {
    date = nextRenewal(member, date)
    out.push(date)
  }
  return out
}

// until when has this member paid, seen from `today`?
export function paidUntil(member, today) {
  let date = member.joined
  while (date <= today) date = nextRenewal(member, date)
  return date
}
