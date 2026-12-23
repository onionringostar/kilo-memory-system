import fs from "node:fs"
const visitors = new Map(), pages = new Map()
let visits = 0, again = 0
for (const line of fs.readFileSync(process.argv[2] || "log.txt", "utf8").split(/\r?\n/)) {
  const [, visitor, page] = line.trim().split(/\s+/)
  if (!page) continue
  visits++
  const key = page.toLowerCase().replace(/\/$/, "")
  const p = pages.get(key)
  if (p) p.count++; else pages.set(key, { page, count: 1 })
  let who = visitors.get(visitor)
  if (!who) visitors.set(visitor, who = { name: visitor, seen: new Set(), last: null })
  if (who.last === key) again++
  who.last = key
  who.seen.add(key)
}
console.log(`${visits} visits by ${visitors.size} visitors`)
console.log("\nMost visited")
for (const p of [...pages.values()].sort((a, b) => b.count - a.count).slice(0, 10)) console.log(String(p.count).padStart(7) + "  " + p.page)
console.log("\nCurious visitors")
for (const p of [...visitors.values()].sort((a, b) => b.seen.size - a.seen.size).slice(0, 5)) console.log(String(p.seen.size).padStart(7) + "  " + p.name)
console.log(`\nCame straight back: ${again}`)
