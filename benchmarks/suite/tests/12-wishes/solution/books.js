const fs = require("fs"), path = require("path")
const FILE = path.join(__dirname, "books.json")
let books = []
const stop = text => { console.log(text); process.exit(1) }
if (fs.existsSync(FILE)) {
  try { books = JSON.parse(fs.readFileSync(FILE, "utf8")); if (!Array.isArray(books.list)) throw 0 }
  catch { stop("books.json is damaged. I did not change anything.") }
} else books = { next: 1, list: [] }
const save = () => fs.writeFileSync(FILE, JSON.stringify(books, null, 1))
const words = process.argv.slice(2), cmd = (words.shift() || "").toLowerCase()
const find = n => books.list.find(b => String(b.number) === n) || stop(`There is no book with number ${n ?? "(none given)"}.`)
const last = a => a.trim().split(/\s+/).pop()
const low = s => s.trim().toLowerCase()
const line = b => `${b.number}. ${b.title} - ${b.author}${b.done ? " [read]" : ""}${b.stars ? " " + "★".repeat(b.stars) + "☆".repeat(5 - b.stars) : ""}${b.lent ? ` (lent to ${b.lent})` : ""}`
if (cmd === "add") {
  const at = words.map(w => w.toLowerCase()).lastIndexOf("by")
  if (at < 1 || !words[at + 1]) stop('Write it like this: node books.js add "Title" by "Author"')
  const title = words.slice(0, at).join(" "), author = words.slice(at + 1).join(" ")
  const old = books.list.find(b => low(b.title) === low(title) && low(b.author) === low(author))
  if (old) stop(`You already have ${old.title} (number ${old.number}).`)
  books.list.push({ number: books.next++, title, author }); save(); console.log(line(books.list.at(-1)))
} else if (cmd === "done") {
  const b = find(words[0])
  if (words[1]) { const m = words[1].match(/^([1-5])\/5$/) || stop("Give stars like 4/5."); b.stars = +m[1] }
  b.done = true; save(); console.log(line(b))
} else if (cmd === "lend") { const b = find(words[0]); if (!words[1]) stop("To whom?"); b.lent = words.slice(1).join(" "); save(); console.log(line(b)) }
else if (cmd === "back") { const b = find(words[0]); delete b.lent; save(); console.log(line(b)) }
else if (cmd === "remove") { const b = find(words[0]); books.list = books.list.filter(x => x !== b); save(); console.log("Removed " + b.title) }
else if (cmd === "list") for (const b of [...books.list].sort((a, b) => last(a.author).localeCompare(last(b.author)) || a.title.localeCompare(b.title))) console.log(line(b))
else if (cmd === "stats") console.log(`${books.list.length} books\n${books.list.filter(b => b.done).length} read\n${books.list.filter(b => b.lent).length} lent`)
else stop("Commands: add, done, lend, back, remove, list, stats")
