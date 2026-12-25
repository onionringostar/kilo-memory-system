const fs = require("fs"), path = require("path")
const [input = "addresses.txt", outDir = "."] = process.argv.slice(2)
const people = new Map(), problems = []
function phone(t) {
  const plus = t.trim().startsWith("+"); let d = t.trim().replace(/^\+/, "").replace(/[\s()\/.-]/g, "")
  if (!/^\d{4,}$/.test(d)) return null
  if (plus) return "+" + d
  if (d.startsWith("00")) return "+" + d.slice(2)
  return d.startsWith("0") ? "+49" + d.slice(1) : null
}
function birthday(t) {
  let m = t.match(/^(\d{4})-(\d\d?)-(\d\d?)$/), y, mo, d
  if (m) [, y, mo, d] = m.map(Number)
  else if ((m = t.match(/^(\d\d?)\.(\d\d?)\.(\d{4}|\d\d)$/))) { d = +m[1]; mo = +m[2]; y = m[3].length === 4 ? +m[3] : +m[3] <= 25 ? 2000 + +m[3] : 1900 + +m[3] }
  else return null
  const x = new Date(Date.UTC(y, mo - 1, d))
  return x.getUTCMonth() === mo - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null
}
fs.readFileSync(input, "utf8").replace(/^\ufeff/, "").split(/\r?\n/).forEach((line, i) => {
  if (!line.trim() || line.startsWith("#")) return
  const bad = why => problems.push(`line ${i + 1}: ${why}: ${line}`)
  const cells = line.split("|").map(s => s.trim()), m = cells[0].match(/^([^,]+),\s*(.+)$/)
  if (cells.length !== 5 || !m) return bad("can't be read")
  const name = (m[2] + " " + m[1]).trim(), key = name.toLowerCase()
  if (!people.has(key)) people.set(key, { name, phones: [], email: null, birthday: null, notes: [] })
  const p = people.get(key), empty = t => !t || t === "-"
  for (const t of cells[1].split(";")) if (!empty(t.trim())) { const n = phone(t); if (!n) bad(`phone "${t.trim()}"`); else if (!p.phones.includes(n)) p.phones.push(n) }
  if (!empty(cells[2])) /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cells[2]) ? p.email = cells[2].toLowerCase() : bad(`email "${cells[2]}"`)
  if (!empty(cells[3])) { const b = birthday(cells[3]); b ? p.birthday = b : bad(`birthday "${cells[3]}"`) }
  for (const t of cells[4].split(";").map(s => s.trim())) if (t && !p.notes.includes(t)) p.notes.push(t)
})
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, "contacts.json"), JSON.stringify([...people.values()].sort((a, b) => a.name.localeCompare(b.name)), null, 2) + "\n")
fs.writeFileSync(path.join(outDir, "problems.txt"), problems.join("\n") + (problems.length ? "\n" : ""))
console.log(`${people.size} people, ${problems.length} problems`)
