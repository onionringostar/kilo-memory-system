import http from "node:http"
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FILES = path.join(HERE, "files")
const users = new Map(Object.entries(JSON.parse(fs.readFileSync(path.join(HERE, "users.json"), "utf8"))))
const ownersFile = path.join(HERE, "owners.json")
const owners = new Map(Object.entries(JSON.parse(fs.readFileSync(ownersFile, "utf8"))))
const saveOwners = () => fs.writeFileSync(ownersFile, JSON.stringify(Object.fromEntries(owners)))
const tokens = new Map()
const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const hash = s => crypto.createHash("sha256").update(String(s)).digest()

const body = req => new Promise((ok, no) => {
  const bits = []; let size = 0
  req.on("data", d => { size += d.length; if (size <= 50e6) bits.push(d) }).on("end", () => size > 50e6 ? no(new Error("too big")) : ok(Buffer.concat(bits).toString("utf8"))).on("error", no)
})
function calculate(text) {
  const t = text.match(/\d+\.?\d*|\.\d+|[-+*/()]/g) || []; let i = 0
  if (t.join("") !== text.replace(/\s/g, "") || text.length > 200) throw new Error("not a sum")
  const sum = () => { let a = mul(); while (t[i] === "+" || t[i] === "-") a = t[i++] === "+" ? a + mul() : a - mul(); return a }
  const mul = () => { let a = one(); while (t[i] === "*" || t[i] === "/") a = t[i++] === "*" ? a * one() : a / one(); return a }
  const one = () => { const x = t[i++]; if (x === "-") return -one(); if (x === "(") { const v = sum(); if (t[i++] !== ")") throw new Error("not a sum"); return v } if (!/\d/.test(x ?? "")) throw new Error("not a sum"); return Number(x) }
  const v = sum(); if (i < t.length) throw new Error("not a sum")
  return v
}

async function handle(req, send) {
  const url = new URL(req.url, "http://localhost")
  if (url.pathname === "/" && req.method === "GET") {
    const find = url.searchParams.get("find") || ""
    const names = fs.readdirSync(FILES).filter(n => n.toLowerCase().includes(find.toLowerCase()))
    return send(200, `<h1>Family files</h1><form><input name="find" value="${esc(find)}"></form>` + (find ? `<p>${names.length} files with ${esc(find)}</p>` : "") +
      `<ul>${names.map(n => `<li><a href="/files/${encodeURIComponent(n)}">${esc(n)}</a></li>`).join("")}</ul>`, "text/html")
  }
  if (url.pathname === "/login" && req.method === "POST") {
    let v; try { v = JSON.parse(await body(req)) } catch { return send(400, "not readable") }
    const u = users.get(v?.name)
    if (!u || !crypto.timingSafeEqual(hash(u.password), hash(v.password))) return send(403, "wrong name or password")
    const token = crypto.randomBytes(24).toString("hex"); tokens.set(token, v.name)
    return send(200, JSON.stringify({ token }), "application/json")
  }
  if (url.pathname === "/size") { try { return send(200, String(calculate(url.searchParams.get("of") || ""))) } catch (e) { return send(400, e.message) } }
  if (url.pathname.startsWith("/files/")) {
    let name; try { name = decodeURIComponent(url.pathname.slice(7)) } catch { return send(400, "not a name") }
    if (!name || /[\\/\0:]/.test(name) || name === "." || name === "..") return send(400, "not a file name")
    const file = path.join(FILES, name), there = fs.existsSync(file)
    if (req.method === "GET") return there ? send(200, fs.readFileSync(file, "utf8")) : send(404, "no such file")
    const user = tokens.get(req.headers.token)
    if (!user) return send(401, "log in first")
    if (there && user !== "admin" && owners.get(name) !== user) return send(403, "this file is not yours")
    if (req.method === "POST") { const text = await body(req); fs.writeFileSync(file, text); if (!owners.has(name)) owners.set(name, user); saveOwners(); return send(200, "saved") }
    if (req.method === "DELETE") { if (!there) return send(404, "no such file"); fs.unlinkSync(file); owners.delete(name); saveOwners(); return send(200, "removed") }
  }
  send(404, "nothing here")
}
http.createServer((req, res) => {
  const send = (status, text, type = "text/plain") => { res.writeHead(status, { "content-type": type + "; charset=utf-8", "x-content-type-options": "nosniff" }); res.end(text) }
  handle(req, send).catch(e => { console.error(e); if (!res.headersSent) send(500, "something went wrong") })
}).listen(Number(process.env.PORT || 4300), () => console.log("Family files are ready"))
