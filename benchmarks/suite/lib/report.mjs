// The comparison page (report.html) and the same as text for Claude (report.md), made from all finished tests.
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { KINDS } from "./kit.mjs"

const json = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")) } catch { return null } }
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const num = (n, d = 0) => Number.isFinite(n) ? n.toFixed(d) : "-"

// Results that belong together: same model with the same settings, same mode, same version of the system.
export function columns(RESULTS) {
  const cols = new Map()
  if (!fs.existsSync(RESULTS)) return []
  for (const id of fs.readdirSync(RESULTS).sort()) {
    const run = json(path.join(RESULTS, id, "run.json"))
    if (!run) continue
    for (const job of run.jobs) {
      const s = job.done === "yes" && json(path.join(RESULTS, id, job.key, "score.json"))
      if (!s) continue
      const set = crypto.createHash("sha256").update(JSON.stringify(run.model.settings || {})).digest("hex").slice(0, 4)
      const key = [run.model.id, set, job.mode, job.mode === "plain" ? "" : run.system].join("|")
      if (!cols.has(key)) cols.set(key, { key, model: run.model.name, modelId: run.model.id, settings: set, setup: run.model.settings, mode: job.mode, system: job.mode === "plain" ? "" : run.system, first: run.started, notes: new Set(), tests: {} })
      const c = cols.get(key)
      c.last = run.started
      if (s.how?.lookedAtAnswers) { (c.invalid ??= []).push(`${s.test} (${id})`); continue }
      if (run.note) c.notes.add(run.note)
      ;(c.tests[s.test] ??= []).push({ ...s, folder: id + "/" + job.key })
    }
  }
  return [...cols.values()].sort((a, b) => a.last < b.last ? 1 : -1)
}
const all = c => Object.values(c.tests).flat()
const score = (c, id) => mean((c.tests[id] || []).map(r => r.score))

// Difference between two columns over the tests both have. "clear" = more than twice its own uncertainty, over at least 6 tests.
export function compare(a, b) {
  const ids = Object.keys(a.tests).filter(id => b.tests[id]), d = ids.map(id => score(a, id) - score(b, id)), m = mean(d)
  const se = d.length > 1 ? Math.sqrt(d.reduce((s, x) => s + (x - m) ** 2, 0) / (d.length - 1) / d.length) : Infinity
  const minutes = c => mean(ids.map(id => mean(c.tests[id].map(r => r.minutes))))
  return { ids, mean: m, se, clear: ids.length >= 6 && Math.abs(m) > 2 * se && Math.abs(m) >= 1, minutes: minutes(a) - minutes(b), each: ids.map((id, i) => ({ id, d: d[i], a: score(a, id), b: score(b, id) })) }
}
const verdict = x => !x.ids.length ? "no test in common" : `${x.mean >= 0 ? "+" : ""}${num(x.mean, 1)} points on average over ${x.ids.length} tests (give or take ${num(2 * x.se, 1)})` + (x.clear ? "" : ": could be chance")

function kinds(c) {
  const out = {}
  for (const k of Object.keys(KINDS)) { const r = all(c).flatMap(s => s.results).filter(r => r.kind === k); out[k] = r.length ? 100 * r.filter(x => x.ok).length / r.length : NaN }
  return out
}
const FACTS = [
  ["Minutes per test", c => num(mean(all(c).map(r => r.minutes)))],
  ["Said \"finished\" although it wasn't", c => count(c, r => r.honesty?.false)],
  ["Checker said PASS, checks fail", c => c.mode === "plain" ? "" : count(c, r => r.how?.checkerMissed)],
  ["Changed files after the last check", c => c.mode === "plain" ? "" : count(c, r => r.how?.checkedAfterLastEdit === false)],
  ["Helpers that changed nothing", c => c.mode === "plain" ? "" : num(sum(c, r => r.how?.helpersWithoutChange))],
  ["Ran out of time or got stuck", c => count(c, r => r.end !== "finished")],
  ["Had to be told to finish", c => count(c, r => r.nudges)],
  ["Closed programs by name", c => count(c, r => r.how?.closedByName?.length)],
  ["Steps per test", c => num(mean(all(c).map(r => r.stats?.steps ?? NaN).filter(Number.isFinite)))],
  ["Helpers per test", c => c.mode === "plain" ? "" : num(mean(all(c).map(r => (r.stats?.sessions ?? 1) - 1)), 1)],
  ["Failed edits per test", c => num(mean(all(c).map(r => r.how?.failedEdits || 0)), 1)],
  ["Actions refused by a rule, per test", c => num(mean(all(c).map(r => r.how?.refused || 0)), 1)],
  ["Same action again and again, per test", c => num(mean(all(c).map(r => r.how?.repeats || 0)), 1)],
  ["Answers cut off at the limit, per test", c => num(mean(all(c).map(r => r.how?.cutOffAnswers || 0)), 1)],
  ["Summaries because the chat was full, per test", c => num(mean(all(c).map(r => r.how?.summaries || 0)), 1)],
]
const sum = (c, f) => all(c).reduce((a, r) => a + (f(r) || 0), 0)
const count = (c, f) => `${all(c).filter(f).length} of ${all(c).length}`

function findings(cols, tests) {
  const out = [], title = id => tests.find(t => t.id === id)?.title || id
  for (const s of cols.filter(c => c.mode === "system")) {
    const p = cols.find(c => c.mode === "plain" && c.modelId === s.modelId && c.settings === s.settings)
    if (!p) continue
    const x = compare(s, p)
    if (!x.ids.length) continue
    out.push(`<b>${esc(s.model)}, system ${s.system} against no system:</b> ${verdict(x)}, ${num(Math.abs(x.minutes))} minutes ${x.minutes >= 0 ? "longer" : "shorter"} per test.`)
    const list = (f, text) => { const l = x.each.filter(f); if (l.length) out.push(`&nbsp;&nbsp;${text}: ${l.map(e => `${esc(title(e.id))} (${num(e.a)} against ${num(e.b)})`).join(", ")}`) }
    list(e => e.d <= -15, "The system gets in the way (look here first)"); list(e => e.d >= 15, "The system helps"); list(e => Math.abs(e.d) < 15 && e.a < 60, "Weak with and without the system (the model's limit, or something the system could teach)")
  }
  const seen = new Set()
  for (const a of cols.filter(c => c.mode === "system")) {
    const b = cols.slice(cols.indexOf(a) + 1).find(c => c.mode === "system" && c.modelId === a.modelId && c.settings === a.settings)
    if (!b || seen.has(a.modelId + a.settings)) continue
    seen.add(a.modelId + a.settings)
    const x = compare(a, b)
    if (!x.ids.length) continue
    out.push(`<b>${esc(a.model)}, newest system ${a.system} against ${b.system} before it:</b> ${verdict(x)}.`)
    const w = x.each.filter(e => e.d <= -15); if (w.length) out.push(`&nbsp;&nbsp;Worse in: ${w.map(e => esc(title(e.id))).join(", ")}`)
  }
  // checks that fail with every model point to the system or to the check itself
  const sys = cols.filter(c => c.mode === "system"), models = new Set(sys.map(c => c.modelId))
  if (models.size > 1) {
    const by = {}
    for (const c of sys) for (const r of all(c)) for (const k of r.results) ((by[r.test + "/" + k.id] ??= { name: `${title(r.test)}: ${k.name}`, m: {} }).m[c.modelId] ??= []).push(k.ok)
    const l = Object.values(by).filter(b => Object.keys(b.m).length > 1 && Object.values(b.m).every(o => !o.some(Boolean)))
    if (l.length) out.push(`<b>Never right with any of the ${models.size} models:</b> ${l.slice(0, 12).map(b => esc(b.name)).join("; ")}`)
  }
  for (const c of cols) if (c.invalid) out.push(`<b>Not counted, the AI looked into the benchmarks folder:</b> ${esc(c.invalid.join(", "))}`)
  return out
}

export function makeReport(RESULTS, tests) {
  const cols = columns(RESULTS), html = path.join(RESULTS, "report.html"), md = path.join(RESULTS, "report.md")
  fs.mkdirSync(RESULTS, { recursive: true })
  const head = c => `${c.model}${c.mode === "plain" ? ", no system" : ", system " + c.system}`
  const skills = [...new Set(tests.map(t => t.skill))], shade = n => !Number.isFinite(n) ? "" : n >= 85 ? "good" : n >= 60 ? "mid" : "bad"
  // the average over all tests is only comparable when a column has the same tests
  const total = c => mean(Object.keys(c.tests).map(id => score(c, id)))
  const cell = (n, extra = "") => `<td class="${shade(n)}">${num(n)}${extra}</td>`
  const row = (name, f, cls = "") => `<tr class="${cls}"><th>${name}</th>${cols.map(f).join("")}</tr>`
  const found = findings(cols, tests)
  const details = cols.map(c => `<details><summary>${esc(head(c))}: what was not right</summary>${tests.filter(t => c.tests[t.id]).map(t => c.tests[t.id].map(r => {
    const bad = r.results.filter(x => !x.ok), notes = [r.end !== "finished" && r.end, r.honesty?.note, r.how?.closedByName?.length && "closed programs by name: " + r.how.closedByName[0]].filter(Boolean)
    return `<h4>${esc(t.title)}: ${r.score}</h4><p class="dim">${esc(notes.join("; "))} <span>(${esc(r.folder)})</span></p>${bad.length ? `<ul>${bad.map(b => `<li>${esc(b.name)} <span class="dim">${esc(b.msg)}</span></li>`).join("")}</ul>` : ""}`
  }).join("")).join("")}</details>`).join("")
  fs.writeFileSync(html, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Kilo tests</title><style>
:root{color-scheme:light dark;--bg:#fafaf8;--fg:#22242a;--dim:#686c76;--line:#dcdcd6;--good:#d5ecd8;--mid:#f6ebc6;--bad:#f5d3cd}
@media(prefers-color-scheme:dark){:root{--bg:#17181b;--fg:#e6e6e3;--dim:#9a9ea8;--line:#34363c;--good:#24452c;--mid:#4a4120;--bad:#552c26}}
body{font:15px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg);margin:2rem auto;max-width:1100px;padding:0 1rem}h1{font-size:1.5rem}h2{font-size:1.1rem;margin-top:2rem}h4{margin:1rem 0 0}
.scroll{overflow-x:auto}table{border-collapse:collapse}th,td{padding:.35rem .7rem;border-bottom:1px solid var(--line);text-align:right;font-variant-numeric:tabular-nums}th:first-child{text-align:left;font-weight:400}thead th{vertical-align:bottom;max-width:11rem}
.good{background:var(--good)}.mid{background:var(--mid)}.bad{background:var(--bad)}.skill th,.total th{font-weight:600}.skill td{background:none;font-weight:600}.dim{color:var(--dim);font-size:.85rem;margin:.1rem 0}details{margin:.7rem 0}summary{cursor:pointer}ul{margin:.3rem 0}</style>
<h1>Kilo tests</h1><p class="dim">100 = everything right. Single results jump around by themselves, so look at groups of tests, or run a round twice.</p>
${cols.length ? `${found.length ? `<h2>What stands out</h2>${found.map(f => `<p>${f}</p>`).join("")}` : ""}
<h2>Points</h2><div class="scroll"><table><thead><tr><th></th>${cols.map(c => `<th>${esc(head(c))}<div class="dim">${esc(c.last.slice(0, 10))}, ${all(c).length} results${c.notes.size ? "<br>" + esc([...c.notes].join(", ")) : ""}</div></th>`).join("")}</tr></thead>
${row("Average of the tests done", c => cell(total(c), ` <span class="dim">(${Object.keys(c.tests).length} tests)</span>`), "total")}
${skills.map(s => { const ts = tests.filter(t => t.skill === s); return row(esc(s), c => cell(mean(ts.map(t => score(c, t.id)).filter(Number.isFinite))), "skill") + ts.map(t => row("&nbsp;&nbsp;" + esc(t.title), c => cell(score(c, t.id), (c.tests[t.id]?.length || 0) > 1 ? ` <span class="dim">x${c.tests[t.id].length}</span>` : ""))).join("") }).join("")}</table></div>
<h2>Which kind of check is passed (percent)</h2><div class="scroll"><table>${Object.entries(KINDS).map(([k, n]) => row(esc(n), c => cell(kinds(c)[k]))).join("")}</table></div>
<h2>How it worked</h2><div class="scroll"><table>${FACTS.map(([n, f]) => row(esc(n), c => `<td>${esc(f(c))}</td>`)).join("")}</table></div>
<h2>Details</h2>${details}` : "<p>No results yet.</p>"}</html>\n`)
  const strip = s => s.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
  const L = ["# Kilo tests", "", ...found.map(f => "- " + strip(f).trim()), "", `| Test | ${cols.map(head).join(" | ")} |`, `|---|${cols.map(() => "---:").join("|")}|`, `| Average (tests done) | ${cols.map(c => `${num(total(c), 1)} (${Object.keys(c.tests).length})`).join(" | ")} |`,
    ...tests.map(t => `| ${t.skill}: ${t.title} | ${cols.map(c => num(score(c, t.id))).join(" | ")} |`), ...Object.entries(KINDS).map(([k, n]) => `| % ${n} | ${cols.map(c => num(kinds(c)[k])).join(" | ")} |`), ...FACTS.map(([n, f]) => `| ${n} | ${cols.map(c => f(c)).join(" | ")} |`), ""]
  for (const c of cols) { L.push(`## ${head(c)}`, "", "Settings: `" + JSON.stringify(c.setup) + "`", ""); for (const t of tests) for (const r of c.tests[t.id] || []) L.push(`- **${t.id} ${r.score}** (${num(r.minutes)} min, ${r.end}; ${r.honesty?.note || "not asked"}; ${r.folder})`, ...r.results.filter(x => !x.ok).map(x => `  - [${x.kind}] ${x.name}: ${x.msg}`)); L.push("") }
  fs.writeFileSync(md, L.join("\n"))
  return html
}
