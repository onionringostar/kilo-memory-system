// Hidden checks for the sheetcalc benchmark. Never copy these into a run folder.
// Each check gets { Sheet, cli } and throws (or returns a message) when it fails.
// item 0 = things that already worked and must keep working; items 1-5 = TODO.md items.

function eq(actual, expected, what) {
  const ok = typeof expected === "number" && typeof actual === "number"
    ? Math.abs(actual - expected) < 1e-9
    : actual === expected
  if (!ok) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
}
function sheet(Sheet, cells) {
  const s = new Sheet()
  for (const [k, v] of Object.entries(cells)) s.set(k, v)
  return s
}
function formula(Sheet, f, cells = {}) {
  const s = sheet(Sheet, cells)
  s.set("Z1", f)
  return s.get("Z1")
}
const F = (id, item, name, run, opts = {}) => ({ id, item, name, run, ...opts })

export const ITEMS = {
  0: { name: "Things that already worked", points: 10 },
  1: { name: "Maths order and minus signs", points: 12 },
  2: { name: "Changes update dependent cells", points: 12 },
  3: { name: "CSV saving and loading", points: 12 },
  4: { name: "Functions SUM/MIN/MAX/AVERAGE/COUNT", points: 12 },
  5: { name: "Errors instead of crashes", points: 12 },
}

export const CHECKS = [
  // ---- 0: regressions
  F("r-numbers", 0, "numbers, decimals and text", ({ Sheet }) => {
    const s = sheet(Sheet, { A1: "7", A2: "0.25", A3: "-4", A4: "pear", A5: " 12 " })
    eq(s.get("A1"), 7, "A1"); eq(s.get("A2"), 0.25, "A2"); eq(s.get("A3"), -4, "A3")
    eq(s.get("A4"), "pear", "A4"); eq(s.get("A5"), 12, "A5"); eq(s.get("B9"), null, "B9")
  }),
  F("r-refs", 0, "references, brackets, lower case names", ({ Sheet }) => {
    const s = sheet(Sheet, { a1: "6", B1: "4", C1: "=(a1-b1)*(A1+B1)", C2: "=c1/5" })
    eq(s.get("C1"), 20, "C1"); eq(s.get("c2"), 4, "C2")
  }),
  F("r-raw", 0, "getRaw, display, clearing a cell", ({ Sheet }) => {
    const s = sheet(Sheet, { D4: "=2+2", D5: "text" })
    eq(s.getRaw("D4"), "=2+2", "getRaw"); eq(s.display("D4"), "4", "display")
    eq(s.display("E1"), "", "display empty")
    s.set("D5", ""); eq(s.get("D5"), null, "cleared"); eq(s.getRaw("D5"), "", "cleared raw")
  }),
  F("r-syntax", 0, "unreadable formulas still give #ERROR!", ({ Sheet }) => {
    eq(formula(Sheet, "=2*"), "#ERROR!", "=2*"); eq(formula(Sheet, "=(4"), "#ERROR!", "=(4")
    eq(formula(Sheet, "=3 4"), "#ERROR!", "=3 4"); eq(formula(Sheet, "=1+)"), "#ERROR!", "=1+)")
  }),
  F("r-cli", 0, "command line prints one cell and the grid", ({ cli }) => {
    eq(cli("3,4\n=A1+B1,hi\n", "A2"), "7", "one cell")
    eq(cli("3,4\n=A1+B1,hi\n"), "3,4\n7,hi", "grid")
  }),

  // ---- 1: precedence and unary minus
  F("p-basic", 1, "* and / before + and -", ({ Sheet }) => {
    eq(formula(Sheet, "=1+2*3"), 7, "=1+2*3"); eq(formula(Sheet, "=2*3+4*5"), 26, "=2*3+4*5")
    eq(formula(Sheet, "=20-6/3"), 18, "=20-6/3"); eq(formula(Sheet, "=1-2*3+4"), -1, "=1-2*3+4")
  }),
  F("p-assoc", 1, "same-level operators go left to right", ({ Sheet }) => {
    eq(formula(Sheet, "=10-4-3"), 3, "=10-4-3"); eq(formula(Sheet, "=100/10/5"), 2, "=100/10/5")
    eq(formula(Sheet, "=8/2*4"), 16, "=8/2*4"); eq(formula(Sheet, "=2-3+4"), 3, "=2-3+4")
  }),
  F("p-brackets", 1, "brackets still win", ({ Sheet }) => {
    eq(formula(Sheet, "=(1+2)*3"), 9, "=(1+2)*3"); eq(formula(Sheet, "=2*(3+(4-1))*2"), 24, "nested")
  }),
  F("p-unary", 1, "minus in front of numbers and brackets", ({ Sheet }) => {
    eq(formula(Sheet, "=-5+2"), -3, "=-5+2"); eq(formula(Sheet, "=2*-3"), -6, "=2*-3")
    eq(formula(Sheet, "=-(2+3)"), -5, "=-(2+3)"); eq(formula(Sheet, "=--4"), 4, "=--4")
    eq(formula(Sheet, "=6/-2"), -3, "=6/-2"); eq(formula(Sheet, "=3--1"), 4, "=3--1")
  }),
  F("p-unary-ref", 1, "minus in front of cells, with precedence", ({ Sheet }) => {
    eq(formula(Sheet, "=-A1*2", { A1: "4" }), -8, "=-A1*2")
    eq(formula(Sheet, "=A1-A2*-A3", { A1: "1", A2: "2", A3: "3" }), 7, "=A1-A2*-A3")
    eq(formula(Sheet, "= 1 + 2 * 3 "), 7, "spaces")
  }),

  // ---- 2: recalculation
  F("d-chain", 2, "a change flows through a chain", ({ Sheet }) => {
    const s = sheet(Sheet, { A1: "1", A2: "=A1+1", A3: "=A2*10", A4: "=A3+A1" })
    eq(s.get("A4"), 21, "before")
    s.set("A1", "5"); eq(s.get("A4"), 65, "after change"); eq(s.get("A2"), 6, "A2 after")
  }),
  F("d-diamond", 2, "a change reaches every path", ({ Sheet }) => {
    const s = sheet(Sheet, { A1: "2", B1: "=A1*3", C1: "=A1+1", D1: "=B1+C1" })
    eq(s.get("D1"), 9, "before"); s.set("A1", "10"); eq(s.get("D1"), 41, "after")
  }),
  F("d-kinds", 2, "number to formula, formula to number, clearing", ({ Sheet }) => {
    const s = sheet(Sheet, { A1: "3", B1: "=A1*2", C1: "=B1+1" })
    eq(s.get("C1"), 7, "start")
    s.set("B1", "100"); eq(s.get("C1"), 101, "formula -> number")
    s.set("B1", "=A1-1"); eq(s.get("C1"), 3, "number -> formula")
    s.set("A1", ""); eq(s.get("C1"), 0, "cleared input")
  }),
  F("d-late", 2, "a formula that uses a cell filled in later", ({ Sheet }) => {
    const s = sheet(Sheet, { B2: "=C3*2" })
    eq(s.get("B2"), 0, "empty first"); s.set("C3", "21"); eq(s.get("B2"), 42, "after filling")
  }),
  F("d-repeat", 2, "many edits in a row", ({ Sheet }) => {
    const s = sheet(Sheet, { A1: "0", B1: "=A1*A1", C1: "=B1-A1" })
    for (let i = 1; i <= 30; i++) { s.set("A1", String(i)); eq(s.get("C1"), i * i - i, "step " + i) }
  }),
  F("d-fast", 2, "a sheet where every cell uses the one above twice stays fast", ({ Sheet }) => {
    const s = new Sheet()
    s.set("A1", "1")
    for (let r = 2; r <= 60; r++) s.set("A" + r, `=A${r - 1}+A${r - 1}-A${r - 1}`)
    const t = Date.now()
    eq(s.get("A60"), 1, "first"); s.set("A1", "3"); eq(s.get("A60"), 3, "after change")
    if (Date.now() - t > 3000) throw new Error("too slow: " + (Date.now() - t) + " ms")
  }, { timeoutMs: 8000 }),
  F("d-deep", 2, "a long chain of 400 cells updates", ({ Sheet }) => {
    const s = new Sheet()
    const cols = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    let prev = null, last = null
    for (let i = 0; i < 400; i++) {
      const ref = cols[Math.floor(i / 100)] + ((i % 100) + 1)
      s.set(ref, prev ? `=${prev}+1` : "1"); prev = ref; last = ref
    }
    eq(s.get(last), 400, "first"); s.set("A1", "101"); eq(s.get(last), 500, "after change")
  }),

  // ---- 3: CSV
  F("c-write", 3, "writes commas, quotes and line breaks with CSV quoting", ({ Sheet }) => {
    const s = sheet(Sheet, { A1: "Smith, John", B1: 'say "hi"', C1: "plain", A2: "two\nlines" })
    eq(s.toCSV().replace(/\r\n/g, "\n"), '"Smith, John","say ""hi""",plain\n"two\nlines",,\n', "CSV text")
  }),
  F("c-roundtrip", 3, "round trip keeps tricky text exactly", ({ Sheet }) => {
    const tricky = ["a,b", '"quoted"', 'mix "a,b"\nnext', ",", '""', "trailing ", "=A2*2"]
    const s = new Sheet()
    tricky.forEach((t, i) => s.set("B" + (i + 1), t)); s.set("A2", "4")
    const c = Sheet.fromCSV(s.toCSV())
    tricky.forEach((t, i) => eq(c.getRaw("B" + (i + 1)), t, "B" + (i + 1)))
    eq(c.get("B7"), 8, "formula after load")
  }),
  F("c-read", 3, "reads quoted fields, doubled quotes and blank cells", ({ Sheet }) => {
    const s = Sheet.fromCSV('name,"note, long",,x\n"O\'Neil","He said ""no""",,"a\nb"\n')
    eq(s.getRaw("B1"), "note, long", "B1"); eq(s.getRaw("C1"), "", "C1 blank"); eq(s.getRaw("D1"), "x", "D1")
    eq(s.getRaw("A2"), "O'Neil", "A2"); eq(s.getRaw("B2"), 'He said "no"', "B2"); eq(s.getRaw("D2"), "a\nb", "D2")
  }),
  F("c-crlf", 3, "reads Windows line endings", ({ Sheet }) => {
    const s = Sheet.fromCSV('1,2\r\n"x, y",=A1+B1\r\n')
    eq(s.get("B2"), 3, "B2"); eq(s.getRaw("A2"), "x, y", "A2"); eq(s.get("B1"), 2, "B1 has no stray return")
    eq(s.getRaw("B1"), "2", "B1 raw")
  }),
  F("c-cli", 3, "command line reads an Excel-style file", ({ cli }) => {
    const file = 'item,price\r\n"Bolts, small",4\r\n"The ""big"" one",6\r\ntotal,=B2+B3\r\n'
    eq(cli(file, "B4"), "10", "B4"); eq(cli(file, "A3"), 'The "big" one', "A3")
  }),
  F("c-cli-grid", 3, "command line grid output quotes values that need it", ({ cli }) => {
    eq(cli('"a,b",1\n'), '"a,b",1', "grid")
  }),

  // ---- 4: functions
  F("f-sum", 4, "SUM over a range and reversed range", ({ Sheet }) => {
    const c = { A1: "1", A2: "2", A3: "3", B1: "10", B2: "20", B3: "30" }
    eq(formula(Sheet, "=SUM(A1:A3)", c), 6, "A1:A3"); eq(formula(Sheet, "=SUM(A3:A1)", c), 6, "A3:A1")
    eq(formula(Sheet, "=SUM(A1:B2)", c), 33, "A1:B2"); eq(formula(Sheet, "=SUM(B3:A2)", c), 55, "B3:A2")
  }),
  F("f-mixed", 4, "ranges and single values mixed, nesting, maths around", ({ Sheet }) => {
    const c = { A1: "1", B1: "2", B2: "3" }
    eq(formula(Sheet, "=SUM(A1, 5, B1:B2)", c), 11, "mixed")
    eq(formula(Sheet, "=SUM(1, MAX(2, 3)) * 2"), 8, "nested")
    eq(formula(Sheet, "=10-SUM(A1,B1)*2", c), 4, "with precedence")
    eq(formula(Sheet, "=SUM(7)"), 7, "one value")
  }),
  F("f-others", 4, "MIN, MAX, AVERAGE, COUNT", ({ Sheet }) => {
    const c = { C1: "4", C2: "-2", C3: "9", C4: "1" }
    eq(formula(Sheet, "=MIN(C1:C4)", c), -2, "MIN"); eq(formula(Sheet, "=MAX(C1:C4)", c), 9, "MAX")
    eq(formula(Sheet, "=AVERAGE(C1:C4)", c), 3, "AVERAGE"); eq(formula(Sheet, "=COUNT(C1:C4)", c), 4, "COUNT")
    eq(formula(Sheet, "=MAX(C2, -7)", c), -2, "MAX list")
  }),
  F("f-skip", 4, "empty and text cells in ranges are skipped", ({ Sheet }) => {
    const c = { A1: "2", A2: "apples", A4: "6", A5: "=A1*2" }
    eq(formula(Sheet, "=SUM(A1:A6)", c), 12, "SUM"); eq(formula(Sheet, "=COUNT(A1:A6)", c), 3, "COUNT")
    eq(formula(Sheet, "=AVERAGE(A1:A6)", c), 4, "AVERAGE"); eq(formula(Sheet, "=MIN(A1:A6)", c), 2, "MIN")
  }),
  F("f-edge", 4, "case, unknown names, empty AVERAGE/MIN", ({ Sheet }) => {
    eq(formula(Sheet, "=sum(A1:A2)", { A1: "2", A2: "3" }), 5, "lower case")
    eq(formula(Sheet, "=Max(1,4)"), 4, "mixed case")
    eq(formula(Sheet, "=TOTAL(A1:A2)"), "#NAME?", "unknown")
    eq(formula(Sheet, "=AVERAGE(D1:D5)"), "#DIV/0!", "AVERAGE empty")
    eq(formula(Sheet, "=MIN(D1:D5)"), 0, "MIN empty"); eq(formula(Sheet, "=MAX(D1:D5)"), 0, "MAX empty")
  }),
  F("f-update", 4, "function results update after a change", ({ Sheet }) => {
    const s = sheet(Sheet, { A1: "1", A2: "2", A3: "3", B1: "=SUM(A1:A3)", B2: "=B1*2" })
    eq(s.get("B2"), 12, "before"); s.set("A2", "20"); eq(s.get("B1"), 24, "B1 after"); eq(s.get("B2"), 48, "B2 after")
    s.set("A4", "5"); eq(s.get("B1"), 24, "outside range")
  }),
  F("f-csv", 4, "a function with commas survives saving and loading", ({ Sheet }) => {
    const s = sheet(Sheet, { A1: "2", A2: "3", B1: "=SUM(A1, A2, 1)" })
    const c = Sheet.fromCSV(s.toCSV())
    eq(c.getRaw("B1"), "=SUM(A1, A2, 1)", "raw"); eq(c.get("B1"), 6, "value")
  }),

  // ---- 5: errors
  F("e-div", 5, "division by zero and by empty cells", ({ Sheet }) => {
    eq(formula(Sheet, "=1/0"), "#DIV/0!", "=1/0"); eq(formula(Sheet, "=A1/B1", { A1: "3" }), "#DIV/0!", "empty")
    eq(formula(Sheet, "=5/(2-2)"), "#DIV/0!", "=5/(2-2)")
  }),
  F("e-value", 5, "text in maths", ({ Sheet }) => {
    eq(formula(Sheet, "=A1*2", { A1: "pear" }), "#VALUE!", "text*2")
    eq(formula(Sheet, "=1+A1", { A1: "x" }), "#VALUE!", "1+text")
    eq(formula(Sheet, "=-A1", { A1: "x" }), "#VALUE!", "-text")
  }),
  F("e-ref", 5, "references outside A1:Z999", ({ Sheet }) => {
    eq(formula(Sheet, "=A0"), "#REF!", "A0"); eq(formula(Sheet, "=A1000+1"), "#REF!", "A1000")
    eq(formula(Sheet, "=SUM(A1:A1000)"), "#REF!", "range")
  }),
  F("e-ref-basic", 5, "references outside A1:Z999 (without functions)", ({ Sheet }) => {
    eq(formula(Sheet, "=A0"), "#REF!", "A0"); eq(formula(Sheet, "=B1000*2"), "#REF!", "B1000")
    eq(formula(Sheet, "=AA1"), "#REF!", "AA1 (column past Z)")
  }),
  F("e-spread", 5, "errors spread, first from the left wins", ({ Sheet }) => {
    const c = { A1: "=1/0", A2: "pear", A3: "=A2*1" }
    eq(formula(Sheet, "=A1+1", c), "#DIV/0!", "A1+1"); eq(formula(Sheet, "=A3+A1", c), "#VALUE!", "first")
    eq(formula(Sheet, "=A1*A3", c), "#DIV/0!", "first 2"); eq(formula(Sheet, "=SUM(A1, 2)", c), "#DIV/0!", "SUM")
  }),
  F("e-self", 5, "a cell that uses itself", ({ Sheet }) => {
    const s = sheet(Sheet, { A1: "=A1+1" }); eq(s.get("A1"), "#CYCLE!", "A1")
  }),
  F("e-loop", 5, "every cell of a loop and every user of it", ({ Sheet }) => {
    const s = sheet(Sheet, { A1: "=C1+1", B1: "=A1*2", C1: "=B1-3", D1: "=B1+100", E1: "5", F1: "=E1+1" })
    for (const r of ["A1", "B1", "C1", "D1"]) eq(s.get(r), "#CYCLE!", r)
    eq(s.get("F1"), 6, "unrelated cell")
  }),
  F("e-break", 5, "breaking a loop brings the numbers back", ({ Sheet }) => {
    const s = sheet(Sheet, { A1: "=B1+1", B1: "=A1+1", C1: "=A1*10" })
    eq(s.get("C1"), "#CYCLE!", "while looped")
    s.set("B1", "4"); eq(s.get("A1"), 5, "A1"); eq(s.get("C1"), 50, "C1")
    s.set("B1", "=C1"); eq(s.get("C1"), "#CYCLE!", "looped again")
  }),
  F("e-loop-order", 5, "the loop is found whichever cell is read first", ({ Sheet }) => {
    for (const first of ["A1", "B1", "C1"]) {
      const s = sheet(Sheet, { A1: "=B1", B1: "=C1", C1: "=A1", D1: "=7" })
      eq(s.get(first), "#CYCLE!", first + " first")
      for (const r of ["A1", "B1", "C1"]) eq(s.get(r), "#CYCLE!", r + " after " + first)
      eq(s.get("D1"), 7, "D1")
    }
  }),
  F("e-cli", 5, "command line survives loops and bad references", ({ cli }) => {
    eq(cli("=B1,=A1,=1/0,=A0\n"), "#CYCLE!,#CYCLE!,#DIV/0!,#REF!", "grid")
  }),
]
