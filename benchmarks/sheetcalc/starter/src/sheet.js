// The spreadsheet: stores what was typed in each cell and works out the values.
import { parseFormula, FormulaError } from "./parser.js"
import { toCSV, fromCSV } from "./csv.js"

const NUMBER = /^-?(\d+\.?\d*|\.\d+)$/

export function normRef(ref) {
  const r = String(ref).trim().toUpperCase()
  if (!/^[A-Z][1-9][0-9]{0,2}$/.test(r)) throw new Error("not a cell name: " + ref)
  return r
}

export function colName(index) { return String.fromCharCode(65 + index) }   // 0 -> "A"
export function colIndex(name) { return name.charCodeAt(0) - 65 }           // "A" -> 0

export function splitRef(ref) {
  return { col: colIndex(ref[0]), row: Number(ref.slice(1)) }
}

export class Sheet {
  constructor() {
    this.cells = new Map()   // "A1" -> what was typed
    this.cache = new Map()   // "A1" -> value worked out last time
  }

  set(ref, raw) {
    ref = normRef(ref)
    if (raw === "" || raw === null || raw === undefined) this.cells.delete(ref)
    else this.cells.set(ref, String(raw))
    this.cache.delete(ref)
  }

  getRaw(ref) {
    return this.cells.get(normRef(ref)) ?? ""
  }

  get(ref) {
    ref = normRef(ref)
    if (this.cache.has(ref)) return this.cache.get(ref)
    const value = this.evaluate(ref)
    this.cache.set(ref, value)
    return value
  }

  display(ref) {
    const v = this.get(ref)
    return v === null ? "" : String(v)
  }

  evaluate(ref) {
    const raw = this.cells.get(ref)
    if (raw === undefined) return null
    if (raw.startsWith("=")) {
      try {
        return this.evalNode(parseFormula(raw.slice(1)))
      } catch (e) {
        if (e instanceof FormulaError) return e.code
        throw e
      }
    }
    if (NUMBER.test(raw.trim())) return Number(raw)
    return raw
  }

  evalNode(node) {
    if (node.type === "num") return node.value
    if (node.type === "ref") {
      const v = this.get(node.ref)
      return v === null ? 0 : v
    }
    if (node.type === "bin") {
      const a = this.evalNode(node.left)
      const b = this.evalNode(node.right)
      switch (node.op) {
        case "+": return a + b
        case "-": return a - b
        case "*": return a * b
        case "/": return a / b
      }
    }
    throw new FormulaError("#ERROR!", "cannot work out " + node.type)
  }

  // The used area: from A1 to the right-most column and bottom row that hold something.
  size() {
    let cols = 0, rows = 0
    for (const ref of this.cells.keys()) {
      const { col, row } = splitRef(ref)
      cols = Math.max(cols, col + 1)
      rows = Math.max(rows, row)
    }
    return { cols, rows }
  }

  toCSV() {
    const { cols, rows } = this.size()
    const out = []
    for (let r = 1; r <= rows; r++) {
      const line = []
      for (let c = 0; c < cols; c++) line.push(this.cells.get(colName(c) + r) ?? "")
      out.push(line)
    }
    return toCSV(out)
  }

  static fromCSV(text) {
    const sheet = new Sheet()
    fromCSV(text).forEach((row, r) => {
      row.forEach((raw, c) => { if (raw !== "") sheet.set(colName(c) + (r + 1), raw) })
    })
    return sheet
  }

  // Every value as text, laid out like the sheet (used by the command line).
  displayGrid() {
    const { cols, rows } = this.size()
    const out = []
    for (let r = 1; r <= rows; r++) {
      const line = []
      for (let c = 0; c < cols; c++) line.push(this.display(colName(c) + r))
      out.push(line)
    }
    return out
  }
}
