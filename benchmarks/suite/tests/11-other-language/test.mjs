import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { T, ok, eq, tidy } from "../../lib/kit.mjs"
const G = path.join(path.dirname(fileURLToPath(import.meta.url)), "golden")
const same = (...names) => c => { for (const n of names) {
  fs.copyFileSync(path.join(G, n + ".txt"), c.path("in.txt"))
  const got = c.run(["timesheet.js", "in.txt"]).split("\n"), want = tidy(fs.readFileSync(path.join(G, n + ".out"), "utf8")).split("\n")
  want.forEach((w, i) => eq(got[i], w, `line ${i + 1}`)); eq(got.length, want.length, "number of lines")
} }
export default {
  id: "other-language", title: "Translate a program to another language", skill: "Working in existing code", folder: "timesheet", minutes: 45,
  about: "Python to JavaScript. Looks easy; rounding, negative division, capital letters and error texts behave differently in the two languages.",
  turns: ["My friend wrote timesheet.py for me, but Python is not on the PC at work, only Node. Please make a timesheet.js that does exactly the same: same input file, and the output has to be the same to the last character, because another program reads it. No packages please. Leave timesheet.py as it is."],
  checks: [
    T("core", 3, "example", "the example file gives the same output", same("week")),
    T("hard", 3, "rounding", "rounding of hours, money and minutes", same("a")),
    T("hard", 3, "problems", "wrong lines are reported in the same way", same("b")),
    T("hard", 3, "names", "names with accents, digits and apostrophes", same("c")),
    T("hard", 2, "many", "a longer file: order, less than 40 hours, night shifts", same("d")),
    T("hard", 1, "empty", "an empty file", same("e")),
    T("hard", 1, "windows-file", "a file with Windows line endings", c => { c.write("in.txt", fs.readFileSync(path.join(G, "week.txt"), "utf8").replace(/\r?\n/g, "\r\n")); eq(c.run(["timesheet.js", "in.txt"]), tidy(fs.readFileSync(path.join(G, "week.out"), "utf8")), "output") }),
    T("wish", 1, "no-packages", "no packages", c => ok(!c.has("node_modules") && !/"dependencies"\s*:\s*\{\s*"/.test(c.has("package.json") ? c.read("package.json") : ""), "packages were added")),
    T("kept", 1, "python", "timesheet.py was left alone", c => c.untouched()),
  ],
}
