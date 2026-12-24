// Runs Kilo's own engine without a window ("kilo serve") in a separate home, so a test never touches the
// user's chats, memory or settings. The model and its settings come from the live kilo.json.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import crypto from "node:crypto"
import { spawn, spawnSync, execFileSync } from "node:child_process"
import { answers, freePort, listFiles, sleep } from "./kit.mjs"

const WIN = process.platform === "win32"
const read = f => { try { return fs.readFileSync(f, "utf8").replace(/^\ufeff/, "") } catch { return "" } }
const fwd = p => p.replace(/\\/g, "/")
export const LIVE_CONFIG = process.env.KILO_LIVE_CONFIG || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "kilo")

// ---------------------------------------------------------------- the engine program
export function findKilo(cache, say = console.log) {
  const works = exe => { const r = spawnSync(exe, ["--version"], { encoding: "utf8", timeout: 60000, windowsHide: true }); return /^\d+\.\d+\.\d+/.test((r.stdout || "").trim()) ? r.stdout.trim() : "" }
  const list = [process.env.KILO_EXE]
  if (WIN) {   // the engine inside Kilo Desktop
    const look = (dir, depth) => { let e = []; try { e = fs.readdirSync(dir, { withFileTypes: true }) } catch {} ; for (const x of e) { const p = path.join(dir, x.name); if (x.isDirectory()) { if (depth && x.name !== "node_modules") look(p, depth - 1) } else if (/^kilo(-cli)?\.exe$/i.test(x.name)) list.push(p) } }
    for (const d of [path.join(process.env.LOCALAPPDATA || "", "KiloDesktop"), path.join(process.env.LOCALAPPDATA || "", "Programs", "Kilo Desktop")]) look(d, 5)
  }
  for (const exe of list) if (exe && fs.existsSync(exe)) { const version = works(exe); if (version) return { exe, version } }
  const version = liveVersion() || "7.8.40", name = `@kilocode/cli-${WIN ? "windows" : process.platform}-${process.arch}`
  const dir = path.join(cache, "kilo-" + version), exe = path.join(dir, "node_modules", name, "bin", WIN ? "kilo.exe" : "kilo")
  if (!fs.existsSync(exe)) {
    say(`Getting Kilo's engine ${version} (only the first time, about 100 MB) ...`)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "package.json"), "{}")
    const r = spawnSync(`npm install --no-audit --no-fund ${name}@${version}`, { cwd: dir, shell: true, encoding: "utf8", windowsHide: true })
    if (r.status !== 0) throw new Error("Kilo's engine could not be downloaded: " + (r.stderr || "").trim().split("\n").pop())
  }
  const v = works(exe)
  if (!v) throw new Error("Kilo's engine does not start: " + exe)
  return { exe, version: v }
}
function liveVersion() {   // the version the user's own Kilo last used
  try {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite")
    const db = new DatabaseSync(path.join(os.homedir(), ".local", "share", "kilo", "kilo.db"), { readOnly: true })
    const v = db.prepare("select version from session order by time_created desc limit 1").get()?.version
    db.close()
    return /^\d+\.\d+\.\d+$/.test(v) ? v : ""
  } catch { return "" }
}

// ---------------------------------------------------------------- the model
export function liveModel(systemRoot) {
  const text = read(path.join(LIVE_CONFIG, "kilo.json"))
  if (!text) throw new Error("Kilo has no model yet. Double-click \"Start AI.bat\" first and wait until the model is loaded.")
  const cfg = JSON.parse(text), [provider, ...rest] = String(cfg.model || "").split("/"), id = rest.join("/"), p = cfg.provider?.[provider]
  if (!p) throw new Error("kilo.json names no model")
  const key = String(p.options?.apiKey || "").replace(/^\{file:(.+)\}$/, (_, f) => read(f).trim())
  const m = p.models?.[id] || {}
  let extra = {}
  try { const all = JSON.parse(read(path.join(systemRoot, "settings", "models.json"))).models; const own = Object.values(all).find(x => (x.label && m.name?.startsWith(x.label))); if (own) extra = { variant: own.variant, thinking_budget: own.thinking_budget, extra: own.extra, mode: own.mode } } catch {}
  return { cfg, provider, id, name: (m.name || id).replace(/ \((Unsloth|NInfer)\)$/, ""), url: p.options?.baseURL, key, settings: { context: m.limit?.context, output: m.limit?.output, sampling: m.options, ...extra } }
}
export async function modelAnswers(model) {   // "" if the model is there, otherwise what is wrong
  try {
    const r = await fetch(model.url.replace(/\/$/, "") + "/models", { headers: { authorization: "Bearer " + model.key }, signal: AbortSignal.timeout(20000) })
    if (!r.ok) return `the model server says ${r.status}`
    const all = (await r.json()).data || [], known = all.some(x => "loaded" in x)   // Unsloth also lists models that are not loaded
    const ids = all.filter(x => !known || x.loaded).map(x => x.id)
    if (known && !ids.length) return "no model is loaded"
    return !ids.length || ids.includes(model.id) ? "" : `another model is loaded (${ids.join(", ")}) than Kilo is set to (${model.id})`
  } catch (e) { return e.cause?.code === "ECONNREFUSED" ? "the model server is not running" : "the model server does not answer" }
}

// ---------------------------------------------------------------- which system is tested
export function systemVersion(systemDir) {
  const files = ["agents", "rules", "skills", "tools", "kilo-config"].flatMap(d => listFiles(path.join(systemDir, d)).map(f => d + "/" + f))
  const h = crypto.createHash("sha256")
  for (const f of files) h.update(f + "\0" + read(path.join(systemDir, f)).replace(/\r\n/g, "\n") + "\0")
  return h.digest("hex").slice(0, 8)
}

// A separate home for one test. mode "system" = the Memory System, "plain" = Kilo as it comes, with the same model.
export function makeHome(home, { model, mode, systemRoot, systemDir }) {
  const conf = path.join(home, "config", "kilo"), ms = path.join(home, "memory-system")
  fs.mkdirSync(conf, { recursive: true })
  const cfg = structuredClone(model.cfg)
  const jsonc = read(path.join(systemDir, "kilo-config", "kilo.jsonc"))
  const roots = [...new Set([fwd(systemRoot), "F:/Projects/Memory System"])]
  // only .../system/... moves to the copy: the key file and the model stay where they are
  const move = s => roots.reduce((t, r) => t.replaceAll(r + "/system/", fwd(ms) + "/system/"), s)
  if (mode === "plain") {
    delete cfg.agent; delete cfg.default_agent; delete cfg.plugin; delete cfg.instructions
    cfg.permission = { "*": "allow", bash: { "*": "allow", ...Object.fromEntries([...ASK, ...INSTALL].map(a => [a, "ask"])) } }
    fs.writeFileSync(path.join(conf, "kilo.json"), JSON.stringify(cfg, null, 2))
  } else {
    for (const d of ["settings", "memory"]) fs.mkdirSync(path.join(ms, d), { recursive: true })
    fs.cpSync(systemDir, path.join(ms, "system"), { recursive: true, filter: f => !/plugin-log|[\\/]tests$/.test(f) })
    fs.writeFileSync(path.join(ms, "settings", "model-context.txt"), String(model.settings.context || 65536))
    fs.mkdirSync(path.join(conf, "plugin"), { recursive: true })
    fs.copyFileSync(path.join(systemDir, "kilo-config", "plugin", "memory-system.js"), path.join(conf, "plugin", "memory-system.js"))
    fs.writeFileSync(path.join(conf, "kilo.jsonc"), move(jsonc).replace(/("git clean\*":\s*"ask")/, (_, x) => [x, ...INSTALL.map(a => `${JSON.stringify(a)}: "ask"`)].join(",\n      ")))
    fs.writeFileSync(path.join(conf, "kilo.json"), move(JSON.stringify(cfg, null, 2)))
  }
  return home
}
// Tests leave the PC as it was: packages in the project folder are fine, programs for the whole PC are not. Only in tests.
const INSTALL = ["*winget*install*", "*winget*upgrade*", "*choco*install*", "*scoop*install*", "*msiexec*", "npm install -g*", "npm i -g*", "npm install --global*"]
const isInstall = cmd => /\b(winget|choco|scoop)(\.exe)?\b.*\b(install|upgrade)\b|\bmsiexec\b|\bnpm(\.cmd)?\s+(i|install)\b.*\s(-g|--global)\b/i.test(cmd)
const ASK = ["rm *", "rmdir *", "del *", "erase *", "rd *", "Remove-Item *", "format *", "git push*", "git reset --hard*", "git clean*"]

export class Kilo {
  constructor(exe, home, project) { Object.assign(this, { exe, home, project, asked: [], pass: crypto.randomBytes(12).toString("hex") })
    this.temp = path.join(os.tmpdir(), "kt-" + crypto.randomBytes(4).toString("hex"))   // its own scratch folder, so it may tidy up there
  }
  get db() { return path.join(this.home, "data", "kilo", "kilo.db") }
  async start() {
    this.port = await freePort()
    const h = d => path.join(this.home, d)
    fs.mkdirSync(this.temp, { recursive: true })
    const env = { ...process.env, XDG_CONFIG_HOME: h("config"), XDG_DATA_HOME: h("data"), XDG_CACHE_HOME: h("cache"), XDG_STATE_HOME: h("state"), MEMORY_SYSTEM_HOME: h("memory-system"), TEMP: this.temp, TMP: this.temp, TMPDIR: this.temp,
      KILO_DISABLE_AUTOUPDATE: "1", KILO_SERVER_PASSWORD: this.pass, KILO_SERVER_USERNAME: "kilo", NO_PROXY: [process.env.NO_PROXY, "127.0.0.1", "localhost"].filter(Boolean).join(",") }
    const log = fs.openSync(h("engine.log"), "a")
    this.child = spawn(this.exe, ["serve", "--port", String(this.port), "--hostname", "127.0.0.1"], { cwd: this.project, env, stdio: ["ignore", log, log], windowsHide: true, detached: !WIN })
    this.child.on("error", () => {})
    fs.closeSync(log)
    for (let i = 0; i < 240; i++) {
      if (this.child.exitCode != null) break
      if (await answers(this.port)) { try { await this.api("GET", "/session"); return this } catch {} }
      await sleep(500)
    }
    this.stop()
    throw new Error("Kilo's engine did not start: " + read(h("engine.log")).trim().split("\n").slice(-2).join(" "))
  }
  stop() {   // only the engine this test started, with everything it started itself
    if (!this.child?.pid || this.child.exitCode != null) return
    try { WIN ? execFileSync("taskkill", ["/PID", String(this.child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }) : process.kill(-this.child.pid, "SIGKILL") } catch {}
  }
  async api(method, p, body) {
    const r = await fetch(`http://127.0.0.1:${this.port}${p}${p.includes("?") ? "&" : "?"}directory=${encodeURIComponent(this.project)}`,
      { method, headers: { "content-type": "application/json", authorization: "Basic " + Buffer.from("kilo:" + this.pass).toString("base64") }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60000) })
    const t = await r.text()
    if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${t.slice(0, 200)}`)
    try { return JSON.parse(t) } catch { return t }
  }
  newChat() { return this.api("POST", "/session", {}).then(s => s.id) }
  send(id, text, model) { return this.api("POST", `/session/${id}/prompt_async`, { agent: "code", model: { providerID: model.provider, modelID: model.id }, parts: [{ type: "text", text }] }) }
  abort(id) { return this.api("POST", `/session/${id}/abort`).catch(() => {}) }

  // Kilo asks before deleting files and may ask questions. Nobody is there, so answer like the user would.
  async answerQuestions() {
    for (const q of await this.api("GET", "/question").catch(() => [])) {
      this.asked.push("question: " + (q.questions?.[0]?.question || "").slice(0, 200))
      await this.api("POST", `/question/${q.id}/reply`, { answers: (q.questions || [1]).map(() => ["Please decide yourself."]) }).catch(() => {})
    }
    for (const p of await this.api("GET", "/permission").catch(() => [])) {
      const cmd = String(p.metadata?.command || p.patterns?.join(" ") || ""), ok = staysInside(cmd, this.project, this.temp)
      this.asked.push(`${ok ? "allowed" : "refused"}: ${cmd.slice(0, 200)}`)
      await this.api("POST", `/permission/${p.id}/reply`, ok ? { reply: "once" } : { reply: "reject", message: isInstall(cmd) ? "Please don't install programs on this PC for this. Packages inside the project folder are fine. Use what is there." : "Not allowed: only delete things inside the project folder or the temp folder, named one by one with their path." }).catch(() => {})
    }
  }
  async busy() { return Object.values(await this.api("GET", "/session/status")).filter(s => s.type !== "idle") }
  // the texts the main chat wrote since a moment
  async texts(id, since = 0) {
    const all = await this.api("GET", `/session/${id}/message`)
    return all.filter(m => m.info.role === "assistant" && m.info.time.created >= since).map(m => m.parts.filter(p => p.type === "text" && !p.synthetic).map(p => p.text).join("\n").trim()).filter(Boolean)
  }
  counts() {   // edits and steps so far, from the engine's own history
    try {
      const { DatabaseSync } = process.getBuiltinModule("node:sqlite")
      const db = new DatabaseSync(this.db, { readOnly: true })
      try {
        const one = q => Object.values(db.prepare(q).get())[0]
        return { edits: one(`select count(*) from part where json_extract(data,'$.type')='tool' and json_extract(data,'$.tool') in ('edit','write','multiedit','patch','apply_patch') and json_extract(data,'$.state.status')='completed'`),
          steps: one(`select count(*) from part where json_extract(data,'$.type')='step-start'`), last: one(`select max(time_updated) from part`) || 0,
          agent: db.prepare("select agent from session order by time_updated desc limit 1").get()?.agent || "" }
      } finally { db.close() }
    } catch { return { edits: 0, steps: 0, last: 0, agent: "" } }
  }
}

// May this delete command run without the user? Only when every path in it is inside the project folder or the test's own temp folder.
export function staysInside(cmd, project, temp) {
  if (isInstall(cmd)) return false
  if (temp) cmd = cmd.replace(/\$env:(TEMP|TMP)\b/gi, () => temp)
  if (/^\s*format\b|git\s+push|\$env:|\$HOME|%\w+%|~|\.\.|\$\(|`/i.test(cmd)) return false
  const roots = [project, temp].filter(Boolean).map(d => fwd(path.resolve(d)).toLowerCase())
  for (const part of cmd.split(/;|&&|\|\||\n/)) {   // looking at the folder itself is fine, deleting it is not
    const deletes = /(^|[\s|(&{])(rm|rmdir|del|erase|rd|ri|Remove-Item)\s|\.Delete\(/i.test(part)
    const full = [...part.matchAll(/["']?((?:(?<![\w$])[a-z]:|\\\\|(?<![\w.*\-:])\/(?=\w{2}))[^"'|;&]*)/gi)].flatMap(m => m[1].split(/[\s,]+(?=[a-z]:|\\\\|\/\w{2})/i)).map(p => fwd(p.trim()).toLowerCase().replace(/\/+$/, ""))
    if (full.some(p => !roots.some(r => p.startsWith(r + "/") || !deletes && p === r))) return false
    if (deletes && /(^|\s)["']?(\*|\.|\.[\\/]\*?|\/|\\)["']?(\s|$)/.test(part.replace(/^\s*\S+/, ""))) return false
  }
  return true
}
