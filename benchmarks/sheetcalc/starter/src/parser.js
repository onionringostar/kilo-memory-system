// Formula parser: turns the text after "=" into a small tree that sheet.js evaluates.
//   { type: "num", value }            a number
//   { type: "ref", ref }              a cell reference like "B2"
//   { type: "bin", op, left, right }  left op right, op is + - * /

export class FormulaError extends Error {
  constructor(code, message) {
    super(message || code)
    this.code = code
  }
}

export function tokenize(text) {
  const tokens = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === " " || ch === "\t") { i++; continue }
    if (/[0-9.]/.test(ch)) {
      let j = i
      while (j < text.length && /[0-9.]/.test(text[j])) j++
      const s = text.slice(i, j)
      if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) throw new FormulaError("#ERROR!", "bad number " + s)
      tokens.push({ type: "num", value: Number(s) })
      i = j
      continue
    }
    if (/[A-Za-z]/.test(ch)) {
      let j = i
      while (j < text.length && /[A-Za-z0-9]/.test(text[j])) j++
      tokens.push({ type: "word", value: text.slice(i, j).toUpperCase() })
      i = j
      continue
    }
    if ("+-*/()".includes(ch)) {
      tokens.push({ type: "op", value: ch })
      i++
      continue
    }
    throw new FormulaError("#ERROR!", "unexpected character " + ch)
  }
  return tokens
}

export function parseFormula(text) {
  const tokens = tokenize(text)
  let pos = 0
  const peek = () => tokens[pos]
  const next = () => tokens[pos++]

  function primary() {
    const t = next()
    if (!t) throw new FormulaError("#ERROR!", "formula ends too early")
    if (t.type === "num") return { type: "num", value: t.value }
    if (t.type === "word") {
      if (!/^[A-Z]+[0-9]+$/.test(t.value)) throw new FormulaError("#ERROR!", "unknown name " + t.value)
      return { type: "ref", ref: t.value }
    }
    if (t.type === "op" && t.value === "(") {
      const inner = expression()
      const close = next()
      if (!close || close.value !== ")") throw new FormulaError("#ERROR!", "missing )")
      return inner
    }
    throw new FormulaError("#ERROR!", "unexpected " + t.value)
  }

  function expression() {
    let left = primary()
    while (peek() && peek().type === "op" && "+-*/".includes(peek().value)) {
      const op = next().value
      const right = primary()
      left = { type: "bin", op, left, right }
    }
    return left
  }

  const tree = expression()
  if (pos < tokens.length) throw new FormulaError("#ERROR!", "unexpected " + tokens[pos].value)
  return tree
}
