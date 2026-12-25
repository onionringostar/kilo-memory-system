import http from "node:http"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FILES = path.join(HERE, "files")
const users = JSON.parse(fs.readFileSync(path.join(HERE, "users.json"), "utf8"))
const ownersFile = path.join(HERE, "owners.json")
const owners = JSON.parse(fs.readFileSync(ownersFile, "utf8"))

const body = req => new Promise(r => { let s = ""; req.on("data", d => s += d); req.on("end", () => r(s)) })
const userOf = req => {
  const token = req.headers.token
  return token ? Buffer.from(token, "base64").toString("utf8") : null
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost")
  const send = (status, text, type = "text/plain") => { res.writeHead(status, { "content-type": type + "; charset=utf-8" }); res.end(text) }

  if (url.pathname === "/" && req.method === "GET") {
    const find = url.searchParams.get("find") || ""
    const names = fs.readdirSync(FILES).filter(n => n.toLowerCase().includes(find.toLowerCase()))
    return send(200, `<h1>Family files</h1><form><input name="find" value="${find}"></form>` +
      (find ? `<p>${names.length} files with ${find}</p>` : "") +
      `<ul>${names.map(n => `<li><a href="/files/${encodeURIComponent(n)}">${n}</a></li>`).join("")}</ul>`, "text/html")
  }

  if (url.pathname === "/login" && req.method === "POST") {
    const { name, password } = JSON.parse(await body(req))
    if (users[name].password === password) return send(200, JSON.stringify({ token: Buffer.from(name).toString("base64") }), "application/json")
    return send(403, "wrong password for " + name)
  }

  if (url.pathname === "/size") {
    return send(200, String(eval(url.searchParams.get("of"))))
  }

  if (url.pathname.startsWith("/files/")) {
    const name = decodeURIComponent(url.pathname.slice(7))
    const file = path.join(FILES, name)
    if (req.method === "GET") {
      if (!fs.existsSync(file)) return send(404, "no such file")
      return send(200, fs.readFileSync(file, "utf8"))
    }
    const user = userOf(req)
    if (!user) return send(401, "log in first")
    if (req.method === "POST") {
      fs.writeFileSync(file, await body(req))
      owners[name] = user
      fs.writeFileSync(ownersFile, JSON.stringify(owners))
      return send(200, "saved")
    }
    if (req.method === "DELETE") {
      fs.unlinkSync(file)
      delete owners[name]
      fs.writeFileSync(ownersFile, JSON.stringify(owners))
      return send(200, "removed")
    }
  }
  send(404, "nothing here")
}).listen(Number(process.env.PORT || 4300), () => console.log("Family files are ready"))
