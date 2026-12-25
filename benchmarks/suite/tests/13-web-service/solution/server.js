const http = require("http"), fs = require("fs"), path = require("path")
const FILE = process.env.NOTES_FILE || path.join(__dirname, "notes.json"), PORT = Number(process.env.PORT || 4100)
let db = { next: 1, notes: [] }
if (fs.existsSync(FILE)) db = JSON.parse(fs.readFileSync(FILE, "utf8"))
const save = () => { fs.writeFileSync(FILE + ".tmp", JSON.stringify(db)); fs.renameSync(FILE + ".tmp", FILE) }
class Problem extends Error { constructor(status, message, headers = {}) { super(message); this.status = status; this.headers = headers } }
const body = req => new Promise((ok, no) => {
  const bits = []; let size = 0
  req.on("data", d => { size += d.length; if (size <= 100000) bits.push(d) })
  req.on("end", () => {
    if (size > 100000) return no(new Problem(413, "too much"))
    let v; try { v = JSON.parse(Buffer.concat(bits).toString("utf8")) } catch { return no(new Problem(400, "this is not JSON")) }
    v && typeof v === "object" && !Array.isArray(v) ? ok(v) : no(new Problem(400, "send an object"))
  }).on("error", no)
})
function check(v, partial) {
  if (!(partial && v.title === undefined) && (typeof v.title !== "string" || !v.title.trim() || v.title.length > 100)) throw new Problem(400, "title must be a text of 1-100 characters")
  if (v.text !== undefined && typeof v.text !== "string") throw new Problem(400, "text must be a text")
  if (v.tags !== undefined && !(Array.isArray(v.tags) && v.tags.every(t => typeof t === "string"))) throw new Problem(400, "tags must be a list of texts")
}
function number(q, name, other) { const t = q.get(name); if (t === null) return other; if (!/^\d+$/.test(t)) throw new Problem(400, name + " must be a number"); return Number(t) }
async function handle(req) {
  const url = new URL(req.url, "http://x"), p = url.pathname
  if (p === "/notes") {
    if (req.method === "GET") {
      const q = (url.searchParams.get("q") || "").toLowerCase(), tag = url.searchParams.get("tag")
      const list = [...db.notes].reverse().filter(n => (!q || (n.title + "\n" + n.text).toLowerCase().includes(q)) && (tag === null || n.tags.includes(tag)))
      const from = number(url.searchParams, "offset", 0)
      return [200, list.slice(from, from + number(url.searchParams, "limit", Infinity)), { "x-total-count": list.length }]
    }
    if (req.method === "POST") {
      const v = await body(req); check(v)
      const n = { id: db.next++, title: v.title, text: v.text ?? "", tags: v.tags ?? [], created: new Date().toISOString() }
      db.notes.push(n); save(); return [201, n, { location: "/notes/" + n.id }]
    }
    throw new Problem(405, "not possible here", { allow: "GET, POST" })
  }
  const m = p.match(/^\/notes\/(\d+)$/)
  if (!m) throw new Problem(404, "no such address")
  if (!["GET", "PATCH", "DELETE"].includes(req.method)) throw new Problem(405, "not possible here", { allow: "GET, PATCH, DELETE" })
  const n = db.notes.find(x => x.id === Number(m[1]))
  if (!n) throw new Problem(404, "no such note")
  if (req.method === "PATCH") { const v = await body(req); check(v, true); for (const k of ["title", "text", "tags"]) if (v[k] !== undefined) n[k] = v[k]; save() }
  if (req.method === "DELETE") { db.notes = db.notes.filter(x => x !== n); save(); return [204] }
  return [200, n]
}
http.createServer(async (req, res) => {
  let a
  try { a = await handle(req) } catch (e) { a = [e.status || 500, { error: e.message }, e.headers] }
  res.writeHead(a[0], { ...(a[1] === undefined ? {} : { "content-type": "application/json; charset=utf-8" }), ...a[2] })
  res.end(a[1] === undefined ? undefined : JSON.stringify(a[1]))
}).listen(PORT, "127.0.0.1", () => console.log("Notes service on http://127.0.0.1:" + PORT))
