import fs from "node:fs"

export function readMembers(file = process.argv[2] || "data/members.csv") {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/)
  const head = lines[0].split(";")
  return lines.slice(1).filter(l => l.trim()).map(line => {
    const cells = line.split(";"), m = {}
    head.forEach((h, i) => { m[h] = (cells[i] || "").trim() })
    m.fee = Number(m.fee || 0)
    m.paid = Number(m.paid || 0)
    return m
  })
}
export function cell(text, width, empty = "") {
  text = String(text || empty)
  return text.length > width ? text.slice(0, width - 1) + "." : text.padEnd(width)
}
export function title(text, width) { console.log(text); console.log("=".repeat(width)) }
