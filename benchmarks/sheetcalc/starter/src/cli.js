#!/usr/bin/env node
// node src/cli.js <file.csv> [cell]
import fs from "node:fs"
import { Sheet } from "./sheet.js"
import { toCSV } from "./csv.js"

const [file, cell] = process.argv.slice(2)
if (!file) {
  console.error("usage: node src/cli.js <file.csv> [cell]")
  process.exit(2)
}
const sheet = Sheet.fromCSV(fs.readFileSync(file, "utf8"))
if (cell) console.log(sheet.display(cell))
else process.stdout.write(toCSV(sheet.displayGrid()))
