const fs = require("fs"), path = require("path")
const file = path.join(__dirname, "questions.txt")
const list = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(l => l.includes("=")).map(l => { const i = l.lastIndexOf("="); return { q: l.slice(0, i).trim(), a: l.slice(i + 1).trim() } })
const given = fs.readFileSync(0, "utf8").split(/\r?\n/)
let right = 0; const wrong = []
list.forEach((x, i) => {
  const a = (given[i] || "").trim()
  console.log(x.q + "?")
  if (a.toLowerCase() === x.a.toLowerCase()) { right++; console.log("Right!") } else { wrong.push(x); console.log("Wrong, it is " + x.a) }
})
console.log(`${right} of ${list.length} points`)
if (wrong.length) console.log("Practise: " + wrong.map(w => w.q).join(", "))
