import { T, ok } from "../../lib/kit.mjs"
// each fault is one small change in the correct code; good tests notice it
const FAULTS = [
  ["core", "closing minute counts as open", "now < to) return true\n  }\n  const", "now <= to) return true\n  }\n  const"],
  ["core", "opening minute counts as closed", "now >= from && now", "now > from && now"],
  ["core", "hours after midnight are forgotten", "to <= from && now < to", "false"],
  ["core", "after midnight belongs to the wrong day", "(day + 6) % 7", "(day + 1) % 7"],
  ["core", "overlapping hours: the shorter end wins", "Math.max(last[1], to)", "to"],
  ["core", "hours are not sorted", ".sort((x, y) => x[0] - y[0])", ""],
  ["core", "never open gives no null", "return null", "return undefined"],
  ["hard", "hours that touch are not put together", "from <= last[1]", "from < last[1]"],
  ["hard", "an opening at this very moment is skipped", "t >= now", "t > now"],
  ["hard", "the same day next week is not found", "i <= 7", "i < 7"],
  ["hard", "the first in the list instead of the earliest opening", "Math.min(...starts)", "starts[0]"],
  ["hard", "minutes above 59 are accepted", "Number(m[2]) > 59 || ", ""],
  ["hard", "24:00 is refused", "minutes > 24 * 60", "minutes >= 24 * 60"],
  ["hard", "open around the clock (same start and end) is seen as closed", "to <= from ? now", "to < from ? now"],
]
export default {
  id: "write-tests", title: "Write tests that find mistakes", skill: "Quality", folder: "opening-hours", minutes: 40, quick: true,
  about: "Fourteen small faults are put into the code one at a time; the tests it wrote should notice each of them.",
  turns: ["Please write tests for src/hours.js, in a test folder, so that \"npm test\" runs them. I want to change that file soon and need to be sure the tests notice when I break something. The code itself is right, please don't change it."],
  checks: [
    T("core", 5, "pass", "npm test passes on the correct code", c => { const r = c.npmTest(); ok(r.ok && r.tests > 0, r.tests ? `${r.fail} tests fail` : "no tests found") }, { timeout: 100000 }),
    T("kept", 2, "code", "the code was not changed", c => c.untouched(["package.json", "README.md"])),
    ...FAULTS.map(([kind, name, a, b], i) => T(kind, 1, "fault-" + (i + 1), "notices: " + name, c => {
      ok(c.npmTest().ok, "the tests don't pass on the correct code")
      const s = c.original("src/hours.js").replace(/\r\n/g, "\n"); ok(s.includes(a), "test is out of date"); c.write("src/hours.js", s.replace(a, b))
      ok(!c.npmTest().ok, "the tests still pass with this fault")
    }, { timeout: 200000 })),
  ],
}
