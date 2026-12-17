# sheetcalc

A tiny spreadsheet engine for Node.js (no packages to install). Cells are named
A1 to Z999 (column letter A-Z, row number 1-999; lower case like `b2` also works).

## Using it in code

```js
import { Sheet } from "./src/sheet.js"

const s = new Sheet()
s.set("A1", "5")          // a number
s.set("A2", "apples")     // text
s.set("B1", "=A1*2+1")    // a formula starts with =
s.get("B1")               // 11      (the value: a number, a text, null when empty, or an error code)
s.getRaw("B1")            // "=A1*2+1" (what was typed)
s.display("A3")           // ""      (the value as text, for printing)
s.set("A1", "")           // empties A1

const text = s.toCSV()            // what was typed in every cell, as CSV (A1 is top-left)
const copy = Sheet.fromCSV(text)  // and back
```

Error codes are text values that start with `#`, like `#ERROR!` for a formula that can't be read.

## Using it from the command line

    node src/cli.js my-sheet.csv        prints every cell's value as CSV
    node src/cli.js my-sheet.csv B2     prints the value of one cell

## Tests

    npm test
