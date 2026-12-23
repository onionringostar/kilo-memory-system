import { Stock } from "./stock.js"
// usage: node src/shop.js <file> <thing> <orders>   each order takes one; prints how many orders went through
const [file, thing, orders] = process.argv.slice(2)
const stock = new Stock(file)
const results = await Promise.all(Array.from({ length: Number(orders) }, () => stock.reserve(thing, 1)))
console.log(results.filter(Boolean).length)
