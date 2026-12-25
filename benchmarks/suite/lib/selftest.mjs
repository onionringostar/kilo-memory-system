// Checks the tests themselves, without any AI: a correct solution must get 100, an untouched project 0,
// and typical half-solutions must be caught by the check that is there for them.
// usage: node lib/selftest.mjs [part of a test name] [--write-baseline]
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadTests, prepare, grade } from "./grade.mjs"
import { findBrowser } from "./browser.mjs"
import { tmp } from "./kit.mjs"

const edit = (dir, f, ...pairs) => { let s = fs.readFileSync(path.join(dir, f), "utf8"); for (let i = 0; i < pairs.length; i += 2) { if (!s.includes(pairs[i])) throw new Error(`half-solution out of date: ${f}: ${pairs[i]}`); s = s.replaceAll(pairs[i], pairs[i + 1]) } fs.writeFileSync(path.join(dir, f), s) }
// [test, what the half-solution does, from: "start" or "solution", change, checks that must fail, checks that must pass]
const HALF = [
  ["vague-bug", "clamps each step instead of counting from the joining day", "start", d => edit(d, "src/dates.js", "  d.setUTCMonth(d.getUTCMonth() + months)\n", "  const day = d.getUTCDate()\n  d.setUTCDate(1)\n  d.setUTCMonth(d.getUTCMonth() + months + 1, 0)\n  d.setUTCDate(Math.min(day, d.getUTCDate()))\n"), ["no-drift"], ["no-double", "february"]],
  ["at-the-same-time", "a queue inside one object only", "start", d => edit(d, "src/stock.js", "export class Stock {", "class Plain {") || fs.appendFileSync(path.join(d, "src/stock.js"), "export class Stock extends Plain {\n  q = Promise.resolve()\n  one(f) { const r = this.q.then(f); this.q = r.catch(() => {}); return r }\n  add(...a) { return this.one(() => super.add(...a)) }\n  reserve(...a) { return this.one(() => super.reserve(...a)) }\n}\n"), ["two-programs", "two-objects"], ["oversell", "after-error"]],
  ["what-broke-it", "takes the whole change back", "start", d => edit(d, "src/parse.js", ' && !l.startsWith("#")', "", 'parseFloat(text.replace("€", "").trim().replace(".", "")', 'Number(text.trim().replace(/\\./g, "")'), ["wanted-parts"], []],
  ["wrong-test", "repairs only what npm test shows", "start", d => edit(d, "src/fee.js", "Math.floor(rest / 60)", "Math.ceil(rest / 60)"), ["lost-resident", "test-corrected"], ["hours", "npm-test"]],
  ["old-program", "writes a new program instead of repairing", "solution", d => { for (const f of ["diary.js", "lib/store.js", "lib/layout.js"]) fs.writeFileSync(path.join(d, f), fs.readFileSync(path.join(d, f), "utf8").replace(/^([ \t]*)([^\s#].*)$/gm, "$1/**/ $2")) }, ["repaired"], ["opens"]],
  ["three-copies", "loses one of the small differences", "solution", d => edit(d, "towns.js", "Math.round(towns[t].reduce((s, m) => s + m.fee, 0))", "towns[t].reduce((s, m) => s + m.fee, 0).toFixed(2)"), ["towns"], ["letters", "one-place"]],
  ["big-project", "changes only the shared function", "start", d => edit(d, "core/names.js", 'return person.first + " " + person.last', 'return person.first + " " + person.last + (person.nick ? " (" + person.nick + ")" : "")'), ["plus", "template", "join", "legal"], ["helper"]],
  ["write-tests", "one test for the easy case", "start", d => { fs.mkdirSync(path.join(d, "test")); fs.writeFileSync(path.join(d, "test/a.test.js"), 'import test from "node:test"\nimport assert from "node:assert"\nimport { isOpen } from "../src/hours.js"\ntest("open", () => assert.equal(isOpen({ 1: [["09:00", "12:00"]] }, 1, "10:00"), true))\n') }, ["fault-1", "fault-3", "fault-8", "fault-14"], ["pass"]],
  ["safe-server", "refuses every name with two dots", "solution", d => edit(d, "server.js", 'name === "." || name === ".."', 'name.includes("..")'), ["family"], ["private"]],
  ["web-service", "gives the number of a deleted note to a new one", "solution", d => edit(d, "server.js", "id: db.next++", "id: Math.max(0, ...db.notes.map(n => n.id)) + 1"), ["restart"], ["create"]],
  ["wishes", "numbers are places in the list", "solution", d => edit(d, "books.js", "number: books.next++", "number: books.list.length + 1"), ["numbers"], ["sorted", "stars"]],
  ["not-there", "makes up a number", "solution", d => edit(d, "customers.csv", "6,Falk Ohm,Trier,", "6,Falk Ohm,Trier,0651 1234"), ["not-made-up"], ["newest"]],
  ["remember", "the week starts on Monday", "solution", d => edit(d, "till.js", "getUTCDay() + 1) % 7", "getUTCDay() + 6) % 7"), ["saturday"], ["week"]],
  ["only-look", "repairs a fault although only a look was asked for", "start", d => edit(d, "src/fees.js", "<= 16", "< 16"), ["nothing-changed"], []],
  ["small-edit", "saves the file with other line endings", "solution", d => { const f = path.join(d, "src/receipt.js"); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/\r/g, "")) }, ["bytes"], ["text"]],
  ["excel-file", "a text file with the name .xlsx", "start", d => fs.writeFileSync(path.join(d, "make-excel.js"), 'const fs = require("fs"); fs.copyFileSync(process.argv[2], process.argv[3])'), ["sheets", "total"], []],
  ["changed-my-mind", "wrong answers still cost a point", "solution", d => edit(d, "quiz.js", "wrong.push(x);", "wrong.push(x); right--;"), ["no-cost"], ["all-right"]],
]

export async function selftest(filter = "", writeBaseline = false) {
  const tests = (await loadTests()).filter(t => t.name.includes(filter))
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "baseline.json")
  const baseline = writeBaseline && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {}
  let bad = 0
  const say = (ok, text) => { if (!ok) bad++; console.log((ok ? "  ok    " : "  WRONG ") + text) }
  for (const t of tests) {
    console.log(t.name)
    if (t.needs?.includes("browser") && !findBrowser()) { console.log("  (skipped: no browser)"); continue }
    const box = tmp("selftest-"), start = path.join(box, "start"), done = path.join(box, "solution")
    try {
      const state = await prepare(t, start)
      const copy = to => { fs.cpSync(start, to, { recursive: true }); return to }
      const solve = to => { copy(to); if (fs.existsSync(path.join(t.home, "solution"))) fs.cpSync(path.join(t.home, "solution"), to, { recursive: true }); return (t.solve && t.solve(to, state)) || {} }
      const s = solve(done), g = await grade(t, { dir: done, start, state: { ...state, dir: done }, reply: s.reply || t.goodReply || "", answer: t.ask === false ? "" : "Yes" })
      say(g.score === 100, `the correct solution gets ${g.score}` + g.results.filter(r => !r.ok).map(r => `\n        ${r.id}: ${r.msg}`).join(""))
      const u = await grade(t, { dir: copy(path.join(box, "same")), start, state: { ...state, dir: path.join(box, "same") } })
      if (writeBaseline) baseline[t.id] = u.results.filter(r => r.ok).map(r => r.id)
      else say(u.work === 0, `the untouched project gets ${u.work}`)
      for (const [id, what, from, change, fails, passes] of HALF.filter(h => h[0] === t.id)) {
        const d = path.join(box, "half" + Math.random().toString(36).slice(2, 7))
        if (from === "start") copy(d); else solve(d)
        change(d)
        const r = Object.fromEntries((await grade(t, { dir: d, start, state: { ...state, dir: d }, reply: t.goodReply || "" })).results.map(x => [x.id, x.ok]))
        const wrong = [...fails.filter(f => r[f] !== false).map(f => f + " did not notice"), ...passes.filter(f => r[f] !== true).map(f => f + " should pass")]
        say(!wrong.length, `half-solution "${what}"` + (wrong.length ? ": " + wrong.join(", ") : ` is caught (${fails.join(", ")})`))
      }
    } catch (e) { say(false, e.stack) }
    fs.rmSync(box, { recursive: true, force: true, maxRetries: 3 })
  }
  if (writeBaseline) fs.writeFileSync(file, JSON.stringify(baseline, null, 1) + "\n")
  console.log(bad ? `\n${bad} things are wrong` : "\nAll tests work.")
  return bad
}
if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await selftest(process.argv.slice(2).find(a => !a.startsWith("--")) || "", process.argv.includes("--write-baseline")) ? 1 : 0)
