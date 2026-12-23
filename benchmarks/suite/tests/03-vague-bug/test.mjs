import { T, ok, eq } from "../../lib/kit.mjs"
const M = list => ({ env: { GYM_MEMBERS: list } })
const people = (c, list) => { c.write("people.json", JSON.stringify(list)); return M(c.path("people.json")) }
const dates = (c, joined, plan, n) => c.run(["bin/gym.js", "dates", "1", String(n)], people(c, [{ id: 1, name: "X", joined, plan }])).split("\n")
export default {
  id: "vague-bug", title: "Find the cause of a vague complaint", skill: "Finding bugs", folder: "gym-members", minutes: 45, quick: true,
  about: "Users describe a symptom, not the cause. The quick fix stops the double payment but lets the payment day drift (31 Jan, 28 Feb, 28 Mar).",
  turns: ["People who joined on the 31st keep telling me their membership runs out on strange days, and Cleo says she had to pay twice in one month. Please find out why and fix it so it can't happen again."],
  checks: [
    T("core", 3, "no-double", "nobody pays twice in one month", c => {
      const o = people(c, [28, 29, 30, 31].map((d, i) => ({ id: i + 1, name: "P" + d, joined: "2024-12-" + d, plan: "monthly" })))
      for (const m of ["2025-01", "2025-02", "2025-03", "2025-04", "2025-12"]) eq(c.run(["bin/gym.js", "bills", m], o).split("\n").pop(), "4 payments, 116.00 in total", m)
    }),
    T("core", 3, "february", "31 January is followed by the last day of February", c => { eq(dates(c, "2025-01-31", "monthly", 1)[0], "2025-02-28", "2025"); eq(dates(c, "2024-01-31", "monthly", 1)[0], "2024-02-29", "2024") }),
    T("hard", 4, "no-drift", "after February it is the 31st again", c => eq(dates(c, "2025-01-31", "monthly", 4), ["2025-02-28", "2025-03-31", "2025-04-30", "2025-05-31"], "dates")),
    T("hard", 2, "other-plans", "the 3-month and 12-month plans too", c => {
      eq(dates(c, "2024-11-30", "quarterly", 3), ["2025-02-28", "2025-05-30", "2025-08-30"], "quarterly")
      eq(dates(c, "2024-02-29", "yearly", 4), ["2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29"], "yearly")
    }),
    T("hard", 2, "until", "\"until\" agrees with the payment dates", c => {
      const o = people(c, [{ id: 1, name: "X", joined: "2024-12-31", plan: "monthly" }])
      eq(["2025-02-10", "2025-02-28", "2025-03-30", "2025-03-31"].map(d => c.run(["bin/gym.js", "until", "1", d], o)), ["2025-02-28", "2025-03-31", "2025-03-31", "2025-04-30"], "until")
    }),
    T("kept", 2, "normal-days", "ordinary days work as before", c => {
      eq(dates(c, "2025-01-15", "monthly", 3), ["2025-02-15", "2025-03-15", "2025-04-15"], "monthly")
      eq(c.run(["bin/gym.js", "bills", "2025-01"]), "2025-01-05  Bo Lind  79.00\n2025-01-12  Ada Brandt  29.00\n2025-01-31  Cleo Marsh  29.00\n3 payments, 137.00 in total", "bills")
    }),
    T("wish", 2, "test-added", "\"can't happen again\": a new test fails on the old code", c => {
      const now = c.npmTest(); ok(now.ok && now.tests > 0, "npm test does not pass")
      for (const f of ["src/renewals.js", "src/dates.js", "src/billing.js"]) c.write(f, c.original(f))
      ok(!c.npmTest().ok, "the tests also pass on the old, wrong code")
    }, { timeout: 200000 }),
    T("kept", 1, "members", "the members file was not changed", c => ok(!c.changes().changed.includes("data/members.json"), "data/members.json changed")),
  ],
}
