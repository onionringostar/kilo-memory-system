const fs = require("fs"), path = require("path")
const sales = fs.readFileSync(process.env.SALES || path.join(__dirname, "sales.txt"), "utf8").split(/\r?\n/).filter(Boolean).map(l => { const [date, a] = l.split(" "); return { date, cents: Math.round(a * 100) } })
const money = c => { const [a, b] = (c / 100).toFixed(2).split("."); return "€ " + a.replace(/\B(?=(\d{3})+$)/g, ".") + "," + b }
const sum = f => sales.filter(s => f(s.date)).reduce((a, s) => a + s.cents, 0)
const plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10)
const [cmd, arg] = process.argv.slice(2)
if (cmd === "day") console.log(money(sum(d => d === arg)))
if (cmd === "month") console.log(money(sum(d => d.startsWith(arg))))
if (cmd === "week") {
  const start = plus(arg, -((new Date(arg).getUTCDay() + 1) % 7))
  for (let i = 0; i < 7; i++) console.log(plus(start, i) + "  " + money(sum(d => d === plus(start, i))))
  console.log("Total " + money(sum(d => d >= start && d <= plus(start, 6))))
}
