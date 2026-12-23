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
  return n.toFixed(2).replace(".", ",") + " EUR"
}
function cell(text, width) {
  text = String(text || "")
  return text.length > width ? text.slice(0, width - 1) + "." : text.padEnd(width)
}

const list = members.slice().sort((a, b) => a.joined < b.joined ? -1 : 1)
console.log("Letters")
console.log("=".repeat(40))
for (const m of list) console.log("Dear " + cell(m.name, 12).trim() + ", member since " + m.joined.slice(0, 4) + ": your fee is " + money(m.fee) + (m.town ? "" : " (address missing)"))
