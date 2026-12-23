import { Stock } from "./stock.js"
// usage: node src/till.js <file> <thing> <sales>   sells one after the other; prints how many could be sold
const [file, thing, sales] = process.argv.slice(2)
const stock = new Stock(file)
let sold = 0
for (let i = 0; i < Number(sales); i++) if (await stock.reserve(thing, 1)) sold++
console.log(sold)
