import fs from "node:fs"

const same = (a, b) => a.toLowerCase().replace(/\/$/, "") === b.toLowerCase().replace(/\/$/, "")

let visits = []
for (const line of fs.readFileSync(process.argv[2] || "log.txt", "utf8").split(/\r?\n/)) {
  const [time, visitor, page] = line.trim().split(/\s+/)
  if (!page) continue
  visits = [...visits, { time, visitor, page }]
}

const visitors = []
for (const v of visits) if (!visitors.includes(v.visitor)) visitors.push(v.visitor)
console.log(`${visits.length} visits by ${visitors.length} visitors`)

const pages = []
for (const v of visits) {
  if (pages.find(p => same(p.page, v.page))) continue
  pages.push({ page: v.page, count: visits.filter(o => same(o.page, v.page)).length })
}
pages.sort((a, b) => b.count - a.count)
console.log("\nMost visited")
for (const p of pages.slice(0, 10)) console.log(String(p.count).padStart(7) + "  " + p.page)

const people = visitors.map(name => {
  const seen = []
  for (const v of visits) if (v.visitor === name && !seen.some(s => same(s, v.page))) seen.push(v.page)
  return { name, count: seen.length }
})
people.sort((a, b) => b.count - a.count)
console.log("\nCurious visitors")
for (const p of people.slice(0, 5)) console.log(String(p.count).padStart(7) + "  " + p.name)

let again = 0
visits.forEach((v, i) => {
  const before = visits.slice(0, i).filter(o => o.visitor === v.visitor).pop()
  if (before && same(before.page, v.page)) again++
})
console.log(`\nCame straight back: ${again}`)
