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
  return n.toFixed(2) + " EUR"
}
function cell(text, width) {
  text = String(text || "-")
  return text.length > width ? text.slice(0, width - 1) + "." : text.padEnd(width)
}

const list = members.filter(m => m.paid < m.fee).sort((a, b) => (b.fee - b.paid) - (a.fee - a.paid) || a.name.localeCompare(b.name))
console.log("Open fees")
console.log("=".repeat(32))
for (const m of list) console.log(cell(m.name, 14) + cell(m.town, 8) + money(m.fee - m.paid))
console.log(list.length + " members, " + money(list.reduce((s, m) => s + m.fee - m.paid, 0)))
