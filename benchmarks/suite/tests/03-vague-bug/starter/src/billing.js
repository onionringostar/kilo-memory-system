import { monthOf } from "./dates.js"
import { plans } from "./plans.js"
import { renewalDates } from "./renewals.js"

// everyone who has to pay in a month ("2025-03"), in the order of their payment date
export function billsFor(members, month) {
  const bills = []
  for (const m of members) {
    for (const date of [m.joined, ...renewalDates(m, 240)]) {
      if (monthOf(date) === month) bills.push({ id: m.id, name: m.name, date, amount: plans[m.plan].price })
      if (monthOf(date) > month) break
    }
  }
  return bills.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
}
