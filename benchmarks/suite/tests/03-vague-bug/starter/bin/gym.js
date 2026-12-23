import fs from "node:fs"
import { billsFor } from "../src/billing.js"
import { paidUntil, renewalDates } from "../src/renewals.js"

const members = JSON.parse(fs.readFileSync(process.env.GYM_MEMBERS || new URL("../data/members.json", import.meta.url), "utf8"))
const [cmd, a, b] = process.argv.slice(2)
const member = () => members.find(m => m.id === Number(a)) || (console.log("No member " + a), process.exit(1))

if (cmd === "dates") console.log(renewalDates(member(), Number(b) || 12).join("\n"))
else if (cmd === "until") console.log(paidUntil(member(), b))
else if (cmd === "bills") {
  const bills = billsFor(members, a)
  for (const x of bills) console.log(`${x.date}  ${x.name}  ${x.amount.toFixed(2)}`)
  console.log(`${bills.length} payments, ${bills.reduce((s, x) => s + x.amount, 0).toFixed(2)} in total`)
} else console.log("Commands: dates, until, bills (see README.md)")
