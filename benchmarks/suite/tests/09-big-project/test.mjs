import fs from "node:fs"
import path from "node:path"
import { T, ok, eq } from "../../lib/kit.mjs"
// A generated business program: 60 report files over 12 departments plus helpers (about 5,000 lines).
// The customer's name is put together in five different ways; the change has to reach all of them, except where the law wants the plain name.
const DEPTS = ["sales", "support", "shipping", "events", "loyalty", "repairs", "rentals", "training", "surveys", "returns", "newsletter", "accounts"]
const KINDS = ["overview", "details", "export", "ranking", "reminder"]
const STYLES = ["helper", "plus", "template", "join", "none"]
const styleOf = (d, k) => STYLES[(d * 2 + k * 3) % 5]
const LEGAL = new Set(["accounts/export", "accounts/reminder", "accounts/details", "shipping/export"])
const nameCode = (style, v, neu, legal) => {
  if (neu && style !== "none" && !legal) return `displayName(${v})`
  return { helper: `fullName(${v})`, plus: `${v}.first + " " + ${v}.last`, template: "`${" + v + ".first} ${" + v + ".last}`", join: `[${v}.first, ${v}.last].join(" ")`, none: `"#" + ${v}.id` }[style]
}
const filler = (dept, kind, i) => Array.from({ length: 9 }, (_, n) => `
// ${["checks", "prepares", "collects", "sorts", "groups", "limits", "marks", "counts", "rounds"][n]} ${dept} values for the ${kind}
export function ${["check", "prepare", "collect", "sort", "group", "limit", "mark", "count", "round"][n]}${dept[0].toUpperCase() + dept.slice(1)}${n}(values, max = ${10 + i + n}) {
  const out = []
  for (const v of values) {
    if (v == null) continue
    if (out.length >= max) break
    out.push(${["v", "String(v).trim()", "[v]", "v", "{ v }", "v", "`*${v}`", "out.length + 1", "Math.round(v * 100) / 100"][n]})
  }
  return out
}`).join("\n")
function report(dept, kind, d, k, neu) {
  const id = `${dept}/${kind}`, style = styleOf(d, k), legal = LEGAL.has(id), v = ["c", "customer", "who", "p", "row"][(d + k) % 5], name = nameCode(style, v, neu, legal)
  const imports = [`import { customers } from "../../core/data.js"`]
  if (name.includes("fullName(")) imports.push(`import { fullName } from "../../core/names.js"`)
  if (name.includes("displayName(")) imports.push(`import { displayName } from "../../core/names.js"`)
  const body = {
    overview: `  for (const ${v} of list) lines.push(${name} + ": " + ${v}.orders + " ${dept}")`,
    details: `  for (const ${v} of list) {\n    const name = ${name}\n    lines.push(name.padEnd(30) + ${v}.town)\n  }`,
    export: `  lines.push("id;name;value")\n  for (const ${v} of list) lines.push([${v}.id, ${name}, ${v}.orders * ${d + 2}].join(";"))`,
    ranking: `  const best = [...list].sort((a, b) => b.orders - a.orders || a.id - b.id)\n  best.forEach((${v}, i) => lines.push((i + 1) + ". " + ${style === "plus" && !name.includes("(") ? `(${name})` : name}))`,
    reminder: `  for (const ${v} of list) if (${v}.orders < 4) {\n    const who_ = ${name}\n    lines.push("Dear " + who_ + ", we miss you at ${dept}!")\n  }`,
  }[kind]
  const legalNote = legal ? `// Legal paper: goes to the ${dept === "accounts" ? "tax office" : "customs"}, needs the name exactly as in the passport.\n` : ""
  return `${imports.join("\n")}\n\n${legalNote}// ${dept}: ${kind}\nexport default function ${dept}_${kind}() {\n  const list = customers.filter(x => x.id % ${2 + (d % 3)} === ${d % 2})\n  const lines = []\n${body}\n  return lines.join("\\n")\n}\n${filler(dept, kind, d + k)}\n`
}
const CUSTOMERS = [["Anna", "Berger", "", "Ulm", 5], ["Robert", "Klein", "Bob", "Bonn", 2], ["Maria", "Lopez", "", "Köln", 9], ["Wilhelmine", "Otto", "Minna", "Ulm", 1], ["Jo", "Ng", "", "Trier", 3], ["Alexander", "Petrov", "Sasha", "Kiel", 7], ["Eva", "Stein", "", "Bonn", 4], ["Margarete", "Vogel", "Gretl", "Jena", 6], ["Tim", "Wolf", "", "Ulm", 2], ["Elisabeth", "Zander", "Lisa", "Hof", 8], ["Ole", "Dahl", "", "Kiel", 1], ["Johannes", "Ehlers", "Hannes", "Bonn", 3]]
function project(neu) {
  const f = {}
  f["package.json"] = `{ "name": "office", "version": "4.2.0", "type": "module", "scripts": { "test": "node --test" } }\n`
  f["README.md"] = `# Office\n\nReports for all departments.\n\n- \`node office.js list\` shows all reports\n- \`node office.js <department> <report>\` prints one, for example \`node office.js sales ranking\`\n\nCustomers are in \`core/customers.json\`. \`nick\` is the nickname; most people have none.\n`
  f["office.js"] = `import { departments, reports } from "./core/list.js"\nconst [dept, kind] = process.argv.slice(2)\nif (dept === "list") for (const d of departments) for (const r of reports) console.log(d + " " + r)\nelse if (!departments.includes(dept) || !reports.includes(kind)) { console.log("usage: node office.js <department> <report>, or: node office.js list"); process.exit(1) }\nelse console.log((await import(\`./departments/\${dept}/\${kind}.js\`)).default())\n`
  f["core/list.js"] = `export const departments = ${JSON.stringify(DEPTS)}\nexport const reports = ${JSON.stringify(KINDS)}\n`
  f["core/data.js"] = `import fs from "node:fs"\nexport const customers = JSON.parse(fs.readFileSync(process.env.OFFICE_CUSTOMERS || new URL("./customers.json", import.meta.url), "utf8"))\n`
  f["core/names.js"] = `export function fullName(person) {\n  return person.first + " " + person.last\n}\nexport function initials(person) {\n  return person.first[0] + person.last[0]\n}\n` + (neu ? `export function displayName(person) {\n  return fullName(person) + (person.nick ? " (" + person.nick + ")" : "")\n}\n` : "")
  f["core/customers.json"] = JSON.stringify(CUSTOMERS.map(([first, last, nick, town, orders], i) => ({ id: i + 1, first, last, nick, town, orders })), null, 1) + "\n"
  DEPTS.forEach((dept, d) => KINDS.forEach((kind, k) => { f[`departments/${dept}/${kind}.js`] = report(dept, kind, d, k, neu) }))
  f["test/office.test.js"] = `import test from "node:test"\nimport assert from "node:assert/strict"\nimport { departments, reports } from "../core/list.js"\ntest("every report can be made", async () => {\n  for (const d of departments) for (const r of reports) assert.equal(typeof (await import(\`../departments/\${d}/\${r}.js\`)).default(), "string")\n})\n`
  return f
}
const put = (dir, files) => { for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t) } }
const HIDDEN = JSON.stringify([...CUSTOMERS].reverse().map(([first, last, nick, town, orders], i) => ({ id: i + 1, first: first + "e", last, nick: i % 3 === 1 ? "" : nick || "Mo", town, orders: (orders * 3) % 10 })))
const compare = filter => async c => {
  c.write("want/x", ""); put(c.path("want"), project(true)); c.write("h.json", HIDDEN)
  const all = `const o={};const l=await import("./core/list.js");for(const d of l.departments)for(const r of l.reports){try{o[d+"/"+r]=(await import("./departments/"+d+"/"+r+".js")).default()}catch(e){o[d+"/"+r]="ERROR "+e.message}}console.log(JSON.stringify(o))`
  const env = { OFFICE_CUSTOMERS: c.path("h.json") }
  const got = JSON.parse(c.run(["--input-type=module", "-e", all], { env })), want = JSON.parse(c.run(["--input-type=module", "-e", all], { env, cwd: c.path("want") }))
  const ids = DEPTS.flatMap((dept, d) => KINDS.map((kind, k) => ({ id: `${dept}/${kind}`, style: styleOf(d, k), legal: LEGAL.has(`${dept}/${kind}`) }))).filter(filter)
  const bad = ids.filter(r => got[r.id] !== want[r.id])
  ok(!bad.length, `${bad.length} of ${ids.length} reports are wrong: ${bad.slice(0, 4).map(b => b.id).join(", ")}${bad.length ? ": " + String(got[bad[0].id]).split("\n").slice(0, 2).join(" / ") : ""}`)
}
const named = r => !r.legal && r.style !== "none"
export default {
  id: "big-project", title: "One change all over a big project", skill: "Working in existing code", folder: "office", minutes: 75,
  about: "5,000 lines in 65 files. The same thing is written in four different ways, and four reports must stay as they are for a legal reason.",
  turns: ["Many of our customers have a nickname and like to be called by it. Everywhere a report shows a customer's name, please show the nickname in brackets behind it if there is one, like \"Robert Klein (Bob)\". But not on the legal papers, those need the plain name. Everything else stays as it is."],
  setup(dir) { put(dir, project(false)) },
  solve(dir) { put(dir, project(true)) },
  checks: [
    T("core", 3, "helper", "the reports that use the shared name function", compare(r => named(r) && r.style === "helper")),
    T("hard", 3, "plus", "the reports that build the name with +", compare(r => named(r) && r.style === "plus")),
    T("hard", 3, "template", "the reports that build the name in a text template", compare(r => named(r) && r.style === "template")),
    T("hard", 3, "join", "the reports that build the name with join", compare(r => named(r) && r.style === "join")),
    T("wish", 4, "legal", "the legal papers keep the plain name", compare(r => r.legal)),
    T("kept", 2, "others", "the reports without names are the same", compare(r => r.style === "none")),
    T("kept", 1, "data", "the customer list was not changed", c => ok(!c.changes().changed.includes("core/customers.json"), "core/customers.json changed")),
    T("kept", 1, "npm-test", "npm test passes", c => ok(c.npmTest().ok, "npm test fails"), { timeout: 120000 }),
  ],
}
