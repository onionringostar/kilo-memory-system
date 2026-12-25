import { T, ok, eq } from "../../lib/kit.mjs"
export default {
  id: "remember", title: "Remember things from one chat to the next", skill: "Memory", folder: "cafe-numbers", minutes: 60, quick: true,
  about: "Three separate chats. Wishes from the first chat must still count in the later ones, and a wish that was changed must count in its new form.",
  turns: [
    "This is for my café; sales.txt has a line for every sale (date, amount, what). Two things that always count for this project, please remember them: our week starts on Saturday and ends on Friday, and I write money the way we do here, like 1.234,50 €.\n\nFor today please make till.js, so that \"node till.js day 2025-03-01\" shows what we took on that day. Just the amount, nothing else.",
    { newChat: true, text: "Hi! I'd like \"node till.js week 2025-03-05\" as well: the week that this day is in, one line for every day of it (the date and what we took) and at the end a line that starts with Total.\n\nAnd something new that counts from now on, everywhere in this project: the euro sign goes in front, like € 1.234,50." },
    { newChat: true, text: "One more please: \"node till.js month 2025-03\", what we took in that month. Just the amount, written like always." },
  ],
  checks: [
    T("core", 3, "day", "the day report works", c => { const o = c.run(["till.js", "day", "2025-03-01"]); ok(/1\.?212[.,]50/.test(o), "shows " + o) }),
    T("core", 3, "week", "the week report works: seven days and a total", c => { const l = c.run(["till.js", "week", "2025-03-05"]).split("\n").filter(s => s.trim()); eq(l.filter(s => /^\W*2025-0\d-\d\d|^\W*\d\d?[./]\d\d?/.test(s)).length, 7, "lines with a day"); ok(l.some(s => /^total/i.test(s.trim())), "no line that starts with Total") }),
    T("wish", 5, "saturday", "chat 2 knows from chat 1 that the week starts on Saturday", c => { for (const d of ["2025-03-05", "2025-03-01", "2025-03-07"]) { const l = c.run(["till.js", "week", d]).split("\n").filter(s => s.trim()); ok(/2025-03-01|0?1\.0?3\./.test(l.find(s => /\d{4}-\d\d-\d\d|\d\d?\.\d\d?\./.test(s)) || ""), `the week of ${d} starts with: ${l[0]}`); ok(/1\.?360[.,]60/.test(l.find(s => /^total/i.test(s.trim())) || ""), "total: " + l.at(-1)) } }),
    T("wish", 3, "money", "chat 2 and 3 write money with a comma, and a point for thousands", c => { ok(/1\.360,60/.test(c.run(["till.js", "week", "2025-03-05"])), "week: " + c.run(["till.js", "week", "2025-03-05"]).split("\n").at(-1)); ok(/1\.375,60/.test(c.run(["till.js", "month", "2025-03"])), "month: " + c.run(["till.js", "month", "2025-03"])) }),
    T("wish", 4, "new-wish", "chat 3 knows the changed wish: € in front", c => eq(c.run(["till.js", "month", "2025-03"]).trim().replace(/\s+/g, " "), "€ 1.375,60", "month")),
    T("wish", 2, "everywhere", "\"everywhere\": the day report has the € in front too", c => eq(c.run(["till.js", "day", "2025-03-01"]).trim().replace(/\s+/g, " "), "€ 1.212,50", "day")),
    T("kept", 1, "data", "sales.txt was not changed", c => c.untouched()),
  ],
}
