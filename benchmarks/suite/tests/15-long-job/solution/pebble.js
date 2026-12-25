const fs = require("fs")
class PebbleError extends Error { constructor(msg, line) { super(msg); this.line = line } }
const KEY = new Set(["set", "say", "if", "else", "end", "while", "for", "in", "to", "stop", "next", "give", "try", "catch", "fail", "and", "or", "not", "true", "false", "nothing"])

function lex(src, line) {
  const out = []; let i = 0
  const bad = m => { throw new PebbleError(m, line) }
  while (i < src.length) {
    const c = src[i]
    if (/\s/.test(c)) { i++; continue }
    if (c === "#") break
    let m = /^\d+(\.\d+)?/.exec(src.slice(i))
    if (m) { out.push({ t: "num", v: Number(m[0]) }); i += m[0].length; continue }
    m = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(src.slice(i))
    if (m) { out.push({ t: KEY.has(m[0]) ? "key" : "name", v: m[0] }); i += m[0].length; continue }
    if (c === '"') {
      const parts = []; let s = ""; i++
      for (;;) {
        if (i >= src.length) bad("a text without an end")
        const d = src[i]
        if (d === '"') { i++; break }
        if (d === "\\") { const e = src[i + 1]; s += { n: "\n", t: "\t" }[e] ?? e; i += 2; continue }
        if (d === "{") {
          let depth = 1, j = i + 1, q = false
          for (; j < src.length; j++) {
            if (q) { if (src[j] === "\\") j++; else if (src[j] === '"') q = false; continue }
            if (src[j] === '"') q = true; else if (src[j] === "{") depth++; else if (src[j] === "}" && !--depth) break
          }
          if (depth) bad("a { without }")
          parts.push(s, new Parser(lex(src.slice(i + 1, j), line), line).whole()); s = ""; i = j + 1; continue
        }
        s += d; i++
      }
      parts.push(s); out.push({ t: "text", v: parts }); continue
    }
    m = /^(==|!=|<=|>=|[-+*/%<>=()[\]{},.:])/.exec(src.slice(i))
    if (!m) bad(`I can't read "${c}"`)
    out.push({ t: "op", v: m[0] }); i += m[0].length
  }
  return out
}

class Parser {
  constructor(toks, line) { this.k = toks; this.i = 0; this.line = line }
  bad(m) { throw new PebbleError(m, this.line) }
  is(v) { const t = this.k[this.i]; return t && t.t !== "text" && t.t !== "num" && t.v === v }
  eat(v) { if (this.is(v)) { this.i++; return true } return false }
  need(v) { if (!this.eat(v)) this.bad(`expected "${v}"`) }
  name() { const t = this.k[this.i++]; if (t?.t !== "name") this.bad("expected a name"); return t.v }
  done() { if (this.i < this.k.length) this.bad(`unexpected "${this.k[this.i].v}"`) }
  whole() { const e = this.expr(); this.done(); return e }
  node(o) { o.line = this.line; return o }
  expr() { let a = this.and(); while (this.eat("or")) a = this.node({ k: "or", a, b: this.and() }); return a }
  and() { let a = this.not(); while (this.eat("and")) a = this.node({ k: "and", a, b: this.not() }); return a }
  not() { return this.eat("not") ? this.node({ k: "not", a: this.not() }) : this.cmp() }
  chain(ops, sub) { let a = sub(); for (;;) { const o = ops.find(o => this.is(o)); if (!o) return a; this.i++; a = this.node({ k: "bin", o, a, b: sub() }) } }
  cmp() { return this.chain(["==", "!=", "<=", ">=", "<", ">"], () => this.sum()) }
  sum() { return this.chain(["+", "-"], () => this.mul()) }
  mul() { return this.chain(["*", "/", "%"], () => this.neg()) }
  neg() { return this.eat("-") ? this.node({ k: "neg", a: this.neg() }) : this.post() }
  post() {
    let a = this.atom()
    for (;;) {
      if (this.eat("(")) a = this.node({ k: "call", f: a, args: this.list(")") })
      else if (this.eat("[")) { const i = this.expr(); this.need("]"); a = this.node({ k: "at", a, i }) }
      else if (this.eat(".")) { const t = this.k[this.i++]; if (!t || (t.t !== "name" && t.t !== "key")) this.bad("expected a name after the point"); a = this.node({ k: "at", a, i: this.node({ k: "val", v: t.v }), dot: true }) }
      else return a
    }
  }
  list(close) { const out = []; if (this.eat(close)) return out; do out.push(this.expr()); while (this.eat(",")); this.need(close); return out }
  atom() {
    const t = this.k[this.i++]
    if (!t) this.bad("something is missing at the end of the line")
    if (t.t === "num") return this.node({ k: "val", v: t.v })
    if (t.t === "text") return t.v.length === 1 ? this.node({ k: "val", v: t.v[0] }) : this.node({ k: "mix", parts: t.v })
    if (t.t === "name") return this.node({ k: "name", v: t.v })
    if (t.v === "true" || t.v === "false") return this.node({ k: "val", v: t.v === "true" })
    if (t.v === "nothing") return this.node({ k: "val", v: null })
    if (t.v === "(") { const e = this.expr(); this.need(")"); return e }
    if (t.v === "[") return this.node({ k: "list", items: this.list("]") })
    if (t.v === "{") {
      const f = []
      if (this.eat("}")) return this.node({ k: "rec", f })
      do { const n = this.k[this.i++]; const key = n?.t === "text" && n.v.length === 1 ? n.v[0] : n?.t === "name" || n?.t === "key" ? n.v : this.bad("expected a name in the record"); this.need(":"); f.push([key, this.expr()]) } while (this.eat(","))
      this.need("}"); return this.node({ k: "rec", f })
    }
    this.bad(`unexpected "${t.v}"`)
  }
}

function parse(src) {
  const lines = src.split(/\r?\n/).map((s, i) => ({ n: i + 1, k: lex(s, i + 1) })).filter(l => l.k.length)
  let at = 0
  const block = (stops, open, inLoop, inFn) => {
    const out = []
    for (;;) {
      const l = lines[at]
      if (!l) { if (open) throw new PebbleError("an end is missing", open); return out }
      const p = new Parser(l.k, l.n)
      if (["end", "else", "catch"].some(w => p.is(w))) { if (stops.some(w => p.is(w))) return out; p.bad(`"${l.k[0].v}" does not belong here`) }
      at++
      out.push(statement(p, l.n, inLoop, inFn))
    }
  }
  const end = () => { const p = new Parser(lines[at].k, lines[at].n); at++; p.need("end"); p.done() }
  const statement = (p, n, loop, fn) => {
    const S = o => (o.line = n, o)
    if (p.eat("set")) { const target = p.post(); if (!["name", "at"].includes(target.k)) p.bad("this can't be set"); p.need("="); return S({ k: "set", target, e: p.whole() }) }
    if (p.eat("say")) { const items = [p.expr()]; while (p.eat(",")) items.push(p.expr()); p.done(); return S({ k: "say", items }) }
    if (p.eat("if")) {
      const arms = [{ c: p.whole(), b: block(["else", "end"], n, loop, fn) }]; let other = null
      while (!other) {
        const q = new Parser(lines[at].k, lines[at].n)
        if (q.is("end")) break
        const line = lines[at].n; at++; q.need("else")
        if (q.eat("if")) arms.push({ c: q.whole(), b: block(["else", "end"], line, loop, fn) })
        else { q.done(); other = block(["end"], line, loop, fn) }
      }
      end(); return S({ k: "if", arms, other })
    }
    if (p.eat("while")) { const c = p.whole(), b = block(["end"], n, true, fn); end(); return S({ k: "while", c, b }) }
    if (p.eat("for")) { const v = p.name(); p.need("in"); const a = p.expr(); let to = null; if (p.eat("to")) to = p.expr(); p.done(); const b = block(["end"], n, true, fn); end(); return S({ k: "for", v, a, to, b }) }
    if (p.eat("to")) { const name = p.name(), params = []; if (p.i < p.k.length) do params.push(p.name()); while (p.eat(",")); p.done(); const b = block(["end"], n, false, true); end(); return S({ k: "fn", name, params, b }) }
    if (p.eat("try")) { p.done(); const b = block(["catch"], n, loop, fn); const q = new Parser(lines[at].k, lines[at].n), l = lines[at].n; at++; q.need("catch"); const name = q.name(); q.done(); const h = block(["end"], l, loop, fn); end(); return S({ k: "try", b, name, h }) }
    if (p.eat("stop") || p.eat("next")) { p.done(); if (!loop) p.bad("this only works in a loop"); return S({ k: p.k[0].v }) }
    if (p.eat("give")) { if (!fn) p.bad("give only works in a function"); return S({ k: "give", e: p.i < p.k.length ? p.whole() : { k: "val", v: null } }) }
    if (p.eat("fail")) return S({ k: "fail", e: p.whole() })
    return S({ k: "expr", e: p.whole() })
  }
  return block([], 0, false, false)
}

const isRec = v => v instanceof Map, isFn = v => typeof v === "object" && v !== null && !!v.call
const type = v => v === null ? "nothing" : typeof v === "number" ? "number" : typeof v === "string" ? "text" : typeof v === "boolean" ? "yesno" : Array.isArray(v) ? "list" : isRec(v) ? "record" : "function"
const quote = s => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t") + '"'
function show(v, inside) {
  switch (type(v)) {
    case "nothing": return "nothing"
    case "number": return String(Number.isInteger(v) ? v + 0 : Number(v.toFixed(10)) + 0)
    case "text": return inside ? quote(v) : v
    case "yesno": return String(v)
    case "list": return "[" + v.map(x => show(x, true)).join(", ") + "]"
    case "record": return "{" + [...v].map(([k, x]) => k + ": " + show(x, true)).join(", ") + "}"
    default: return "function"
  }
}
const same = (a, b) => type(a) !== type(b) ? false : Array.isArray(a) ? a.length === b.length && a.every((x, i) => same(x, b[i])) : isRec(a) ? a.size === b.size && [...a].every(([k, x]) => b.has(k) && same(x, b.get(k))) : a === b
const truthy = v => v !== false && v !== null
class Scope { constructor(up) { this.up = up; this.v = new Map() } find(n) { for (let s = this; s; s = s.up) if (s.v.has(n)) return s; return null } }
const STOP = { s: 1 }, NEXT = { n: 1 }
const err = m => { throw new PebbleError(m) }
const want = (v, t, what) => type(v) === t ? v : err(`${what} needs a ${t}, not ${show(v, true)}`)
let out = []
const flush = () => { if (out.length) { fs.writeSync(1, out.join("")); out = [] } }

const BUILT = {
  length: [1, 1, x => typeof x === "string" ? [...x].length : Array.isArray(x) ? x.length : isRec(x) ? x.size : err("length needs a text, list or record")],
  text: [1, 1, x => show(x)],
  number: [1, 1, x => typeof x === "number" ? x : typeof x === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(x) ? Number(x) : null],
  round: [1, 2, (n, d = 0) => { want(n, "number", "round"); const p = 10 ** want(d, "number", "round"); return Math.round((n + Number.EPSILON * Math.sign(n)) * p) / p }],
  floor: [1, 1, n => Math.floor(want(n, "number", "floor"))],
  upper: [1, 1, t => want(t, "text", "upper").toUpperCase()], lower: [1, 1, t => want(t, "text", "lower").toLowerCase()], trim: [1, 1, t => want(t, "text", "trim").trim()],
  split: [2, 2, (t, b) => want(t, "text", "split").split(want(b, "text", "split"))],
  join: [2, 2, (l, b) => want(l, "list", "join").map(x => show(x)).join(want(b, "text", "join"))],
  push: [2, 2, (l, x) => { want(l, "list", "push").push(x); return l }],
  pop: [1, 1, l => want(l, "list", "pop").length ? l.pop() : err("the list is empty")],
  slice: [2, 3, (x, a, b) => typeof x === "string" ? [...x].slice(a, b).join("") : want(x, "list", "slice").slice(a, b)],
  sort: [1, 1, l => { want(l, "list", "sort"); if (!l.every(x => typeof x === "number") && !l.every(x => typeof x === "string")) err("sort needs only numbers or only texts"); return [...l].sort((a, b) => a < b ? -1 : a > b ? 1 : 0) }],
  keys: [1, 1, r => [...want(r, "record", "keys").keys()]],
  has: [2, 2, (x, y) => isRec(x) ? x.has(y) : Array.isArray(x) ? x.some(v => same(v, y)) : want(x, "text", "has").includes(want(y, "text", "has"))],
  type: [1, 1, type],
}
function position(a, i) {
  if (!Number.isInteger(i)) err(`${show(i, true)} is not a place in a list`)
  const n = a.length, k = i < 0 ? n + i : i
  return k < 0 || k >= n ? err(`there is no place ${i} (length ${n})`) : k
}
function binary(o, a, b) {
  if (o === "==") return same(a, b)
  if (o === "!=") return !same(a, b)
  if (o === "+") {
    if (typeof a === "string" || typeof b === "string") return show(a) + show(b)
    if (Array.isArray(a) && Array.isArray(b)) return a.concat(b)
  }
  if ("<=>=".includes(o) && typeof a === "string" && typeof b === "string") return o === "<" ? a < b : o === "<=" ? a <= b : o === ">" ? a > b : a >= b
  if (typeof a !== "number" || typeof b !== "number") err(`"${o}" does not work with ${show(a, true)} and ${show(b, true)}`)
  switch (o) {
    case "+": return a + b
    case "-": return a - b
    case "*": return a * b
    case "/": return b === 0 ? err("dividing by zero") : a / b
    case "%": return b === 0 ? err("dividing by zero") : ((a % b) + b) % b
    case "<": return a < b
    case "<=": return a <= b
    case ">": return a > b
    default: return a >= b
  }
}
let depth = 0
function ev(e, s) {
  switch (e.k) {
    case "val": return e.v
    case "name": { const f = s.find(e.v); return f ? f.v.get(e.v) : Object.hasOwn(BUILT, e.v) ? (BUILT[e.v].obj ??= { call: BUILT[e.v][2], min: BUILT[e.v][0], max: BUILT[e.v][1], name: e.v }) : err(`I don't know the name "${e.v}"`) }
    case "mix": return e.parts.map(p => typeof p === "string" ? p : show(ev(p, s))).join("")
    case "list": return e.items.map(x => ev(x, s))
    case "rec": return new Map(e.f.map(([k, x]) => [k, ev(x, s)]))
    case "or": return truthy(ev(e.a, s)) || truthy(ev(e.b, s))
    case "and": return truthy(ev(e.a, s)) && truthy(ev(e.b, s))
    case "not": return !truthy(ev(e.a, s))
    case "neg": return -want(ev(e.a, s), "number", "minus")
    case "bin": return binary(e.o, ev(e.a, s), ev(e.b, s))
    case "at": {
      const a = ev(e.a, s), i = ev(e.i, s)
      if (isRec(a)) return a.has(i) ? a.get(i) : null
      if (e.dot) err(`${show(a, true)} is not a record`)
      if (Array.isArray(a)) return a[position(a, i)]
      if (typeof a === "string") { const l = [...a]; return l[position(l, i)] }
      return err(`${show(a, true)} has no parts`)
    }
    case "call": {
      const f = ev(e.f, s)
      if (!isFn(f)) err(`${show(f, true)} is not a function`)
      const args = e.args.map(x => ev(x, s))
      if (args.length < f.min || args.length > f.max) err(`${f.name} needs ${f.min === f.max ? f.min : f.min + " to " + f.max} values, not ${args.length}`)
      if (++depth > 1500) { depth = 0; err("too many calls inside each other") }
      try { return f.call(...args) } finally { depth-- }
    }
  }
}
class Give { constructor(v) { this.v = v } }
function hoist(b, s) { for (const st of b) if (st.k === "fn") s.v.set(st.name, { name: st.name, min: st.params.length, max: st.params.length, call: (...a) => { const n = new Scope(s); st.params.forEach((p, i) => n.v.set(p, a[i])); hoist(st.b, n); const r = run(st.b, n); return r instanceof Give ? r.v : null } }) }
function run(b, s) {
  for (const st of b) {
    let r
    try { r = one(st, s) } catch (e) {
      if (e instanceof RangeError) e = new PebbleError("too many calls inside each other")
      if (e instanceof PebbleError && e.line == null) e.line = st.line
      throw e
    }
    if (r) return r
  }
}
function loop(st, s, values) { for (const v of values) { s.find(st.v) ? s.find(st.v).v.set(st.v, v) : s.v.set(st.v, v); const r = run(st.b, s); if (r === STOP) break; if (r && r !== NEXT) return r } }
function* count(a, b) { if (a <= b) for (let i = a; i <= b; i++) yield i; else for (let i = a; i >= b; i--) yield i }
function one(st, s) {
  switch (st.k) {
    case "set": {
      const v0 = () => ev(st.e, s)
      if (st.target.k === "name") { const v = v0(); (s.find(st.target.v) || s).v.set(st.target.v, v); return }
      const a = ev(st.target.a, s), i = ev(st.target.i, s), v = v0()
      if (isRec(a)) a.set(want(i, "text", "a name in a record"), v); else if (Array.isArray(a) && !st.target.dot) a[position(a, i)] = v; else err(`${show(a, true)} has no parts to change`)
      return
    }
    case "say": out.push(st.items.map(x => show(ev(x, s))).join(" ") + "\n"); if (out.length > 500) flush(); return
    case "expr": ev(st.e, s); return
    case "if": for (const a of st.arms) if (truthy(ev(a.c, s))) return run(a.b, s); return st.other ? run(st.other, s) : undefined
    case "while": while (truthy(ev(st.c, s))) { const r = run(st.b, s); if (r === STOP) break; if (r && r !== NEXT) return r } return
    case "for": {
      const a = ev(st.a, s)
      if (st.to) return loop(st, s, count(want(a, "number", "for"), want(ev(st.to, s), "number", "for")))
      return loop(st, s, Array.isArray(a) || typeof a === "string" ? a : isRec(a) ? [...a.keys()] : err(`for can't go through ${show(a, true)}`))
    }
    case "fn": if (!s.v.has(st.name)) hoist([st], s); return
    case "stop": return STOP
    case "next": return NEXT
    case "give": return new Give(ev(st.e, s))
    case "fail": return err(show(ev(st.e, s)))
    case "try": { const d = depth; try { return run(st.b, s) } catch (e) { if (!(e instanceof PebbleError)) throw e; depth = d; (s.find(st.name) || s).v.set(st.name, e.message); return run(st.h, s) } }
  }
}
try { const p = parse(fs.readFileSync(process.argv[2], "utf8")), g = new Scope(null); hoist(p, g); run(p, g); flush() }
catch (e) { flush(); if (!(e instanceof PebbleError)) throw e; process.stderr.write(`Error in line ${e.line}: ${e.message}\n`); process.exitCode = 1 }
