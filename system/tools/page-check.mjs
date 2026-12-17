// =====================================================================================
//  Page checker for the Memory System: opens a web page in a HIDDEN browser, reports what
//  went wrong, and ALWAYS closes that browser again (only the one it started - never yours).
//
//    node page-check.mjs <file or URL> [options]
//
//    --wait <s>        seconds to let the page run after it loads (default 10)
//    --until "<js>"    instead of a fixed wait: wait until this JavaScript is true (max --timeout)
//    --eval "<js>"     JavaScript to run at the end; its result is printed (repeatable)
//    --shot <file.png> save a screenshot (only when someone will really look at it)
//    --size <WxH>      window size (default 800x450 - small = less work for the computer)
//    --timeout <s>     hard limit for the whole run (default 90). The browser is closed at the end, always.
//    --overlaps        3D scenes: list solid objects that pass THROUGH each other (checked 3 times,
//                      about 1 s apart, so moving parts are caught). The page must expose its scene
//                      as window.__scene (window.scene also works).
//    --ignore <names>  with --overlaps: comma-separated mesh names to leave out (e.g. ground,water)
//    --gpu             use the graphics card instead of software drawing (off by default: the
//                      AI model needs the graphics card's memory)
//
//  Uses Microsoft Edge or Google Chrome. Runs at low priority so the AI model stays fast.
//  Needs Node 22 or newer (built-in WebSocket). No other installs.
// =====================================================================================
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawn, execFileSync } from "node:child_process"
import { pathToFileURL, fileURLToPath } from "node:url"

const args = process.argv.slice(2)
const opt = { wait: 10, until: "", evals: [], shot: "", size: "800x450", timeout: 90, gpu: false, target: "", overlaps: false, ignore: "" }
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  const next = () => args[++i]
  if (a === "--wait") opt.wait = Number(next())
  else if (a === "--until") opt.until = next()
  else if (a === "--eval") opt.evals.push(next())
  else if (a === "--shot") opt.shot = next()
  else if (a === "--size") opt.size = next()
  else if (a === "--timeout") opt.timeout = Number(next())
  else if (a === "--gpu") opt.gpu = true
  else if (a === "--overlaps") opt.overlaps = true
  else if (a === "--ignore") opt.ignore = next()
  else if (a === "--help" || a === "-h") { usage(); process.exit(0) }
  else if (!opt.target) opt.target = a
}
function usage() {
  console.log('Usage: node page-check.mjs <file or URL> [--wait 10] [--until "js"] [--eval "js"] [--shot out.png] [--size 800x450] [--timeout 90] [--overlaps] [--ignore a,b] [--gpu]')
}
if (!opt.target) { usage(); process.exit(2) }
if (!(opt.wait >= 0)) opt.wait = 10
if (!(opt.timeout > 5)) opt.timeout = 90

let url = opt.target
if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && !/^about:|^data:/i.test(url)) {
  const f = path.resolve(url)
  if (!fs.existsSync(f)) { console.log(`PAGE CHECK FAILED: file not found: ${f}`); process.exit(2) }
  url = pathToFileURL(f).href
}

// ------------------------------------------------------------------ find a browser
function findBrowser() {
  const env = process.env.PAGE_CHECK_BROWSER
  if (env && fs.existsSync(env)) return env
  const pf = process.env["ProgramFiles"] || "C:/Program Files"
  const pf86 = process.env["ProgramFiles(x86)"] || "C:/Program Files (x86)"
  const local = process.env.LOCALAPPDATA || ""
  const list = process.platform === "win32" ? [
    `${pf86}/Microsoft/Edge/Application/msedge.exe`, `${pf}/Microsoft/Edge/Application/msedge.exe`,
    `${pf}/Google/Chrome/Application/chrome.exe`, `${pf86}/Google/Chrome/Application/chrome.exe`,
    `${local}/Google/Chrome/Application/chrome.exe`,
  ] : process.platform === "darwin" ? [
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ] : ["/usr/bin/microsoft-edge", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/opt/pw-browsers/chromium"]
  return list.find((p) => p && fs.existsSync(p)) || ""
}
const exe = findBrowser()
if (!exe) { console.log("PAGE CHECK FAILED: no Edge or Chrome found (set PAGE_CHECK_BROWSER to its path)."); process.exit(2) }

// ------------------------------------------------------------------ start it (hidden, own profile, low priority)
const [W, H] = (opt.size.match(/^(\d+)x(\d+)$/) || [0, 800, 450]).slice(1).map(Number)
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "page-check-"))
const flags = [
  "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
  "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
  "--disable-background-networking", "--disable-component-update", "--mute-audio",
  "--allow-file-access-from-files", "--renderer-process-limit=1",
]
if (!opt.gpu) flags.push("--disable-gpu", "--enable-unsafe-swiftshader")
if (process.platform === "linux" && process.getuid && process.getuid() === 0) flags.push("--no-sandbox")
flags.push("about:blank")

// The browser inherits this script's priority, so lower it first (keeps the AI model fast).
try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch {}
const child = spawn(exe, flags, { stdio: "ignore", detached: process.platform !== "win32", windowsHide: true })
child.on("error", () => {})
let closed = false
function closeBrowser() {
  if (closed) return
  closed = true
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true })
    else process.kill(-child.pid, "SIGKILL")
  } catch {}
  try { child.kill("SIGKILL") } catch {}
  for (let i = 0; i < 10; i++) {           // Windows keeps the profile locked for a moment
    try { fs.rmSync(profile, { recursive: true, force: true }); break } catch { const t = Date.now(); while (Date.now() - t < 300) {} }
  }
}
process.on("exit", closeBrowser)
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) { try { process.on(sig, () => process.exit(130)) } catch {} }

// ------------------------------------------------------------------ report
const started = Date.now()
const secs = () => ((Date.now() - started) / 1000).toFixed(1)
const report = { loaded: "", until: "", exceptions: [], consoleErrors: [], failed: [], evals: [], shot: "", overlaps: "" }
function short(s, n = 300) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n) + "..." : s }
function finish(problem) {
  const out = [`PAGE CHECK: ${url}`]
  if (problem) out.push(`PROBLEM: ${problem}`)
  out.push(`loaded: ${report.loaded || "no"}`)
  if (opt.until) out.push(`until ${opt.until}: ${report.until || "not reached"}`)
  out.push(`uncaught errors: ${report.exceptions.length}`, ...report.exceptions.slice(0, 8).map((x) => "  - " + x))
  out.push(`console errors: ${report.consoleErrors.length}`, ...report.consoleErrors.slice(0, 8).map((x) => "  - " + x))
  if (report.failed.length) out.push(`failed downloads: ${report.failed.length}`, ...report.failed.slice(0, 6).map((x) => "  - " + x))
  for (const e of report.evals) out.push(`eval ${e}`)
  if (report.overlaps) out.push(report.overlaps)
  if (report.shot) out.push(`screenshot: ${report.shot}`)
  closeBrowser()
  out.push(`browser: closed (ran ${secs()} s)`)
  console.log(out.join("\n"))
  process.exit(problem ? 1 : 0)
}
const hard = setTimeout(() => finish(`hard time limit of ${opt.timeout} s reached`), opt.timeout * 1000)

// ------------------------------------------------------------------ talk to it (Chrome DevTools Protocol)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function devtoolsPort() {
  const f = path.join(profile, "DevToolsActivePort")
  for (let i = 0; i < 300; i++) {
    if (child.exitCode !== null) throw new Error("the browser closed right after starting")
    try { const p = parseInt(fs.readFileSync(f, "utf8").split("\n")[0], 10); if (p > 0) return p } catch {}
    await sleep(100)
  }
  throw new Error("the browser did not start within 30 s")
}
let ws, nextId = 1
const waiting = new Map()
const listeners = []
function send(method, params = {}) {
  const id = nextId++
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }))
}
function on(method, fn) { listeners.push([method, fn]) }

async function main() {
  const port = await devtoolsPort()
  let page
  for (let i = 0; i < 50 && !page; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      page = list.find((t) => t.type === "page")
    } catch {}
    if (!page) await sleep(100)
  }
  if (!page) throw new Error("could not find the browser tab")
  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("could not connect to the browser")) })
  ws.onmessage = (m) => {
    const msg = JSON.parse(typeof m.data === "string" ? m.data : m.data.toString())
    if (msg.id && waiting.has(msg.id)) {
      const w = waiting.get(msg.id); waiting.delete(msg.id)
      msg.error ? w.reject(new Error(msg.error.message)) : w.resolve(msg.result)
    } else if (msg.method) for (const [name, fn] of listeners) if (name === msg.method) fn(msg.params || {})
  }
  on("Runtime.exceptionThrown", (p) => {
    const d = p.exceptionDetails || {}
    const where = d.url ? ` (${d.url.split("/").pop()}:${(d.lineNumber || 0) + 1})` : ""
    report.exceptions.push(short((d.exception && d.exception.description) || d.text) + where)
  })
  on("Runtime.consoleAPICalled", (p) => {
    if (p.type !== "error" && p.type !== "assert") return
    report.consoleErrors.push(short((p.args || []).map((a) => a.value !== undefined ? a.value : a.description || "").join(" ")))
  })
  on("Log.entryAdded", (p) => { const e = p.entry || {}; if (e.level === "error") report.consoleErrors.push(short(e.text + (e.url ? ` (${e.url})` : ""))) })
  const reqUrl = new Map()
  on("Network.requestWillBeSent", (p) => reqUrl.set(p.requestId, p.request && p.request.url))
  on("Network.loadingFailed", (p) => { if (!p.canceled) report.failed.push(short(`${reqUrl.get(p.requestId) || "?"} (${p.errorText})`, 200)) })
  let loaded = false
  on("Page.loadEventFired", () => { loaded = true })
  await Promise.all([send("Runtime.enable"), send("Log.enable"), send("Page.enable"), send("Network.enable")])
  await send("Page.navigate", { url })
  const loadLimit = Date.now() + Math.min(60, opt.timeout - 5) * 1000
  while (!loaded && Date.now() < loadLimit) await sleep(100)
  report.loaded = loaded ? `yes, after ${secs()} s` : "NO (the page did not finish loading)"

  const evaluate = async (expr, ms = 10000, raw = false) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true, timeout: ms })
    if (r.exceptionDetails) return "ERROR: " + short((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text, 200)
    const v = r.result ? (r.result.value !== undefined ? r.result.value : r.result.description) : undefined
    if (raw && typeof v === "string") return v.slice(0, 4000)
    return v === undefined ? "undefined" : short(typeof v === "string" ? v : JSON.stringify(v), 500)
  }
  if (opt.until) {
    const limit = started + (opt.timeout - 5) * 1000
    while (Date.now() < limit) {
      const v = await evaluate(`Boolean(${opt.until})`)
      if (v === "true") { report.until = `yes, after ${secs()} s`; break }
      await sleep(500)
    }
  } else await sleep(opt.wait * 1000)
  for (const e of opt.evals) report.evals.push(`${short(e, 80)} => ${await evaluate(e)}`)
  if (opt.overlaps) report.overlaps = await checkOverlaps(evaluate)
  if (opt.shot) {
    const r = await send("Page.captureScreenshot", { format: "png" })
    const f = path.resolve(opt.shot)
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, Buffer.from(r.data, "base64"))
    report.shot = f
  }
  clearTimeout(hard)
  finish(report.exceptions.length || !loaded ? "the page has errors (listed below)"
    : opt.until && !report.until ? "the --until condition never became true" : "")
}
// ------------------------------------------------------------------ 3D: parts passing through each other
async function checkOverlaps(evaluate) {
  const probeFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "overlap-probe.mjs")
  let src = ""
  try { src = fs.readFileSync(probeFile, "utf8").replace(/^export /gm, "") } catch { return "overlap check: could not read " + probeFile }
  const ignore = JSON.stringify(opt.ignore ? opt.ignore.split(",").map((x) => x.trim()).filter(Boolean) : [])
  const expr = `(async () => {
    ${src}
    let root = window.__scene || window.scene
    if (!root) for (const k of Object.keys(window)) { try { const v = window[k]; if (v && v.isScene) { root = v; break } } catch {} }
    if (!root) return "overlap check: NOT RUN - the page does not expose its scene. Add  window.__scene = scene  to the page's code."
    const merged = new Map(); let meshes = 0, skipped = []
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, 1000))
      const r = findOverlaps(root, { ignore: ${ignore} })
      if (r.error) return "overlap check: " + r.error
      meshes = r.meshes; skipped = r.skipped
      for (const p of r.pairs) { const k = p.a + "|" + p.b; if (!merged.has(k) || merged.get(k).hits < p.hits) merged.set(k, p) }
    }
    const pairs = [...merged.values()].sort((a, b) => b.hits - a.hits)
    return describeOverlaps({ meshes, pairs, skipped }) + (pairs.length ? "\\n  (each pair above cuts through the other at some moment: a real 3D problem unless it is truly meant to be one solid piece)" : "")
  })()`
  return await evaluate(expr, 60000, true)
}

main().catch((e) => finish(String(e && e.message || e)))
