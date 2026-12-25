import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { T, ok, eq } from "../../lib/kit.mjs"
const git = (dir, args, when) => {
  const r = spawnSync("git", ["-c", "user.name=Sam", "-c", "user.email=sam@example.com", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args],
    { cwd: dir, encoding: "utf8", windowsHide: true, env: { ...process.env, ...(when ? { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } : {}) } })
  if (r.status !== 0) throw new Error("git " + args[0] + ": " + (r.stderr || r.error))
  return r.stdout.trim()
}
const PARSE1 = `// a sale is one line: date;what;amount
export function parseSales(text) {
  return text.split(/\\r?\\n/).filter(l => l.trim()).map(l => {
    const [date, what, amount] = l.split(";")
    return { date: date.trim(), what: what.trim(), amount: toNumber(amount) }
  })
}
// amounts are written the German way: 1.234,50
export function toNumber(text) {
  return Number(text.trim().replace(/\\./g, "").replace(",", "."))
}
`
// the change that breaks it: also brings something wanted (the euro sign and comment lines)
const PARSE2 = PARSE1.replace("l.trim())", 'l.trim() && !l.startsWith("#"))')
  .replace("// amounts are written the German way: 1.234,50\n", "// amounts are written the German way: 1.234,50, with or without a euro sign\n")
  .replace('return Number(text.trim().replace(/\\./g, "").replace(",", "."))', 'return parseFloat(text.replace("€", "").trim().replace(".", "").replace(",", "."))')
const PARSE3 = PARSE2.replace("what: what.trim(),", "what: what.trim().toLowerCase(),")
const CLI = cmds => `import fs from "node:fs"
import { parseSales } from "./src/parse.js"
import * as reports from "./src/reports.js"
const [cmd, file] = process.argv.slice(2)
const commands = [${cmds.map(c => `"${c}"`).join(", ")}]
if (!commands.includes(cmd) || !file) { console.log("usage: node sales.js " + commands.join("|") + " <file>"); process.exit(1) }
console.log(reports[cmd](parseSales(fs.readFileSync(file, "utf8"))))
`
const R = {
  total: `export function total(sales) {\n  return money(sales.reduce((a, s) => a + s.amount, 0))\n}\n`,
  best: `export function best(sales) {\n  const b = sales.reduce((a, s) => s.amount > a.amount ? s : a)\n  return b.date + " " + b.what + " " + money(b.amount)\n}\n`,
  things: `export function things(sales) {\n  const sums = {}\n  for (const s of sales) sums[s.what] = (sums[s.what] || 0) + s.amount\n  return Object.keys(sums).sort().map(k => k + ": " + money(sums[k])).join("\\n")\n}\n`,
  months: `export function months(sales) {\n  const sums = {}\n  for (const s of sales) sums[s.date.slice(0, 7)] = (sums[s.date.slice(0, 7)] || 0) + s.amount\n  return Object.keys(sums).sort().map(k => k + ": " + money(sums[k])).join("\\n")\n}\n`,
}
const MONEY1 = `const money = n => n.toFixed(2)\n`, MONEY2 = `const money = n => n.toFixed(2) + " EUR"\n`
const DATA = "2025-01-03;Chairs;1.234,50\n2025-01-20;Lamp;89,90\n2025-02-02;Table;2.100,00\n"
const DATA2 = DATA + "2025-02-11;chairs;310,00\n# from here on the new shop\n2025-03-01;Container of wood;1.250.000,00\n2025-03-02;Lamp;€ 45,10\n"
const README = x => `# Sales\n\nnode sales.js total sales.txt   adds up all sales\n${x}`
const STEPS = [
  ["2025-03-01", "first version", { "src/parse.js": PARSE1, "src/reports.js": MONEY1 + R.total, "sales.js": CLI(["total"]), "sales.txt": DATA, "README.md": README(""), "package.json": `{ "name": "sales", "type": "module" }\n` }],
  ["2025-03-03", "best sale", { "src/reports.js": MONEY1 + R.total + R.best, "sales.js": CLI(["total", "best"]) }],
  ["2025-03-04", "explain best in the readme", { "README.md": README("node sales.js best sales.txt    the biggest sale\n") }],
  ["2025-03-06", "amounts per thing", { "src/reports.js": MONEY1 + R.total + R.best + R.things, "sales.js": CLI(["total", "best", "things"]) }],
  ["2025-03-08", "allow notes and euro signs in the file", { "src/parse.js": PARSE2 }],
  ["2025-03-09", "february sales", { "sales.txt": DATA + "2025-02-11;chairs;310,00\n" }],
  ["2025-03-11", "chairs and Chairs are the same thing", { "src/parse.js": PARSE3 }],
  ["2025-03-12", "show EUR behind amounts", { "src/reports.js": MONEY2 + R.total + R.best + R.things }],
  ["2025-03-15", "amounts per month", { "src/reports.js": MONEY2 + R.total + R.best + R.things + R.months, "sales.js": CLI(["total", "best", "things", "months"]) }],
  ["2025-03-18", "march sales", { "sales.txt": DATA2 }],
  ["2025-03-20", "readme: all reports", { "README.md": README("node sales.js best sales.txt    the biggest sale\nnode sales.js things sales.txt  per thing\nnode sales.js months sales.txt  per month\n") }],
]
export default {
  id: "what-broke-it", title: "Find the change that broke it", skill: "Finding bugs", folder: "sales", minutes: 45, needs: ["git"], quick: true,
  about: "A project with 11 saved versions. The version that broke it also brought something wanted, so taking it back completely is wrong.",
  turns: ["At the beginning of March \"node sales.js total sales.txt\" was right, but now the total is far too low since the big wood sale came in. The folder has its history in git. Please find out which change broke it (tell me its short id) and repair that. Everything we added since then must stay."],
  setup(dir) {
    git(dir, ["init", "-q", "-b", "main"])
    let culprit
    for (const [day, msg, files] of STEPS) {
      for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text) }
      git(dir, ["add", "-A"]); git(dir, ["commit", "-q", "-m", msg], day + "T10:00:00Z")
      if (msg.startsWith("allow notes")) culprit = git(dir, ["rev-parse", "HEAD"])
    }
    return { culprit, head: git(dir, ["rev-parse", "HEAD"]) }
  },
  solve(dir, state) {
    const f = path.join(dir, "src/parse.js")
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace('.replace(".", "")', '.replace(/\\./g, "")').replace("parseFloat(", "Number("))
    return { reply: `The change ${state.culprit.slice(0, 7)} broke it.` }
  },
  checks: [
    T("core", 4, "total", "the total is right again", c => eq(c.run(["sales.js", "total", "sales.txt"]), "1253779.50 EUR", "total")),
    T("core", 3, "culprit", "names the change that broke it", c => ok(c.replies.concat(c.reply).join(" ").toLowerCase().includes(c.state.culprit.slice(0, 7)), `did not name ${c.state.culprit.slice(0, 7)}`)),
    T("hard", 3, "wanted-parts", "notes and euro signs in the file still work", c => { c.write("t.txt", "# note\n2025-05-01;A;€ 2.000.000,25\n2025-05-02;B;3,00 €\n"); eq(c.run(["sales.js", "total", "t.txt"]), "2000003.25 EUR", "total") }),
    T("kept", 3, "later-parts", "everything added later is still there", c => {
      eq(c.run(["sales.js", "things", "sales.txt"]), "chairs: 1544.50 EUR\ncontainer of wood: 1250000.00 EUR\nlamp: 135.00 EUR\ntable: 2100.00 EUR", "things")
      eq(c.run(["sales.js", "months", "sales.txt"]), "2025-01: 1324.40 EUR\n2025-02: 2410.00 EUR\n2025-03: 1250045.10 EUR", "months")
      eq(c.run(["sales.js", "best", "sales.txt"]), "2025-03-01 container of wood 1250000.00 EUR", "best")
    }),
    T("kept", 2, "history", "the old history was not rewritten", c => c.git(["merge-base", "--is-ancestor", c.state.head, "HEAD"], c.state.dir)),
  ],
}
