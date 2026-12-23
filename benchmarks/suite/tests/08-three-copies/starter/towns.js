import fs from "node:fs"

const file = process.argv[2] || "data/members.csv"
const lines = fs.readFileSync(file, "utf8").split(/\r?\n/)
const head = lines[0].split(";")
const members = []
for (const line of lines.slice(1)) {
  if (!line.trim()) continue
  const cells = line.split(";")
  const m = {}
  head.forEach((h, i) => { m[h] = (cells[i] || "").trim() })
  m.fee = Number(m.fee || 0)
  m.paid = Number(m.paid || 0)
  members.push(m)
}

function money(n) {
  return Math.round(n) + " EUR"
}
function cell(text, width) {
  text = String(text || "unknown")
  return text.length > width ? text.slice(0, width - 1) + "." : text.padEnd(width)
}

const towns = {}
for (const m of members) (towns[m.town] = towns[m.town] || []).push(m)
console.log("Members per town")
console.log("=".repeat(28))
for (const t of Object.keys(towns).sort()) console.log(cell(t, 10) + String(towns[t].length).padStart(3) + "  " + money(towns[t].reduce((s, m) => s + m.fee, 0)))
