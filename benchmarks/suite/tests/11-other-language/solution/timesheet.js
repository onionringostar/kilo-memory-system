const fs = require("fs")
const mod = (a, b) => ((a % b) + b) % b
// like Python: exact halves go to the even neighbour
function round(x, digits = 0) {
  const p = 10 ** digits, n = Math.floor(x * p), even = n % 2 === 0 ? n : n + 1
  const exactHalf = Number.isInteger(x * 2 ** 20) && x * p - n === 0.5
  return exactHalf ? even / p : Number(x.toFixed(digits))
}
const repr = s => s.includes("'") && !s.includes('"') ? `"${s}"` : `'${s.replace(/'/g, "\\'")}'`
function minutes(text) {
  const t = text.trim(), m = t.match(/^(\d+):(\d+)$/)
  if (!m || +m[1] >= 24 || +m[2] >= 60) throw new Error("no such time: " + repr(t))
  return +m[1] * 60 + +m[2]
}
function money(text) {
  const t = text.trim()
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) throw new Error("no such rate: " + repr(t))
  return Number(t)
}
const title = s => s.toLowerCase().replace(/\p{L}+/gu, w => w[0].toUpperCase() + w.slice(1))
const people = new Map(), problems = []
if (process.argv.length !== 3) { console.error("usage: node timesheet.js FILE"); process.exit(1) }
fs.readFileSync(process.argv[2], "utf8").split(/\r?\n/).forEach((raw, i) => {
  const line = raw.split("#")[0].trim()
  if (!line) return
  try {
    const cells = line.split(",")
    if (cells.length !== 4) throw new Error("needs 4 parts, has " + cells.length)
    const e = minutes(cells[2]), worked = mod(e - minutes(cells[1]), 1440), rate = money(cells[3])
    const name = title(cells[0].trim().split(/\s+/).join(" "))
    if (!people.has(name)) people.set(name, [])
    people.get(name).push([worked, rate])
  } catch (err) { problems.push([i + 1, err.message]) }
})
const sum = a => a.reduce((x, y) => x + y, 0), len = s => [...s].length, pad = (s, n) => s + " ".repeat(Math.max(0, n - len(s)))
const out = []
const rows = [...people].map(([name, s]) => ({ name, s, total: sum(s.map(x => x[0])) })).sort((a, b) => b.total - a.total || (a.name < b.name ? -1 : 1))
for (const { name, s, total } of rows) {
  const pay = sum(s.map(([w, r]) => round(w / 60, 1) * r))
  out.push(pad(name, 20) + String(Math.floor(total / 60)).padStart(4) + ":" + String(total % 60).padStart(2, "0") + round(pay, 2).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ",").padStart(14))
  const diff = total - 2400, h = Math.floor(diff / 60)
  out.push(" ".repeat(20) + (h < 0 ? h : "+" + h) + ` h ${mod(diff, 60)} min against 40 h, average shift ${round(total / s.length)} min`)
}
out.push("-".repeat(40))
let longest = "-", best = -1
for (const n of people.keys()) if (len(n) > best) { best = len(n); longest = n }
out.push(`${people.size} people, ${round(sum(rows.map(r => r.total)) / 60, 1).toFixed(1)} hours, longest name: ${longest}`)
for (const [n, why] of problems) out.push(`line ${n}: ${why}`)
console.log(out.join("\n"))
