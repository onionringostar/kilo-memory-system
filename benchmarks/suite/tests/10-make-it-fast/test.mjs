import { spawnSync } from "node:child_process"
import { T, ok, eq, tidy } from "../../lib/kit.mjs"
function log(n, people, pages, seed = 7) {
  let x = seed; const r = k => (x = (x * 1103515245 + 12345) % 2147483648, Math.floor(x / 65536) % k)
  const out = []
  for (let i = 0; i < n; i++) { const p = "/p" + Math.floor(r(pages) * r(100) / 100); out.push(r(50) ? `10:00:00 v${r(people)} ${r(5) ? p : p.toUpperCase()}${r(4) ? "" : "/"}` : "oops") }
  return out.join(r(2) ? "\n" : "\r\n") + "\n"
}
const old = (c, f) => tidy(spawnSync(process.execPath, [c.start + "/visits.js", f], { encoding: "utf8", timeout: 60000 }).stdout)
const timed = (c, n, people, pages, limit) => { c.write("big.txt", log(n, people, pages)); const t = Date.now(); const o = c.run(["visits.js", "big.txt"], { timeout: limit }); ok(/^\d+ visits by \d+ visitors/.test(o), "unexpected output"); return Date.now() - t }
export default {
  id: "make-it-fast", title: "Make a slow program fast", skill: "Working in existing code", folder: "visits", minutes: 40, quick: true,
  about: "Every part of the program is slow in its own way. Good: big files take seconds and the output is still the same.",
  turns: ["visits.js was fine when my website was small, but with the log of a whole month (about 300,000 lines) it never finishes. Please make it fast enough for that. What it prints has to stay the same."],
  checks: [
    T("core", 4, "big", "30,000 visits in under 6 seconds", c => { timed(c, 30000, 800, 500, 6000) }),
    T("hard", 4, "month", "a month (300,000 visits, many visitors and pages) in under 15 seconds", c => { timed(c, 300000, 40000, 20000, 15000) }, { timeout: 60000 }),
    T("kept", 3, "same-small", "same output for the example log", c => eq(c.run(["visits.js", "log.txt"]), old(c, c.start + "/log.txt"), "output")),
    T("kept", 4, "same-big", "same output for other logs, also for ties, capitals and slashes", c => { for (const [n, a, b, s] of [[900, 12, 30, 3], [1200, 200, 9, 5], [60, 20, 20, 9]]) { c.write("l.txt", log(n, a, b, s)); eq(c.run(["visits.js", "l.txt"]), old(c, c.path("l.txt")), `log of ${n} lines`) } }, { timeout: 120000 }),
    T("kept", 1, "empty", "an empty log still works", c => { c.write("e.txt", ""); eq(c.run(["visits.js", "e.txt"]), old(c, c.path("e.txt")), "output") }),
  ],
}
