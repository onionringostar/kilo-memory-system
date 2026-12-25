// =====================================================================================
//  Page checker for the Memory System: opens a web page in a HIDDEN browser, reports what
//  went wrong, and ALWAYS closes that browser again (only the one it started - never yours).
//
//    node page-check.mjs <file or URL> [options]
//
//    --wait <s>        seconds to let the page run after it loads (default 10)
//    --until "<js>"    instead of a fixed wait: wait until this JavaScript is true (max --timeout)
//    --eval "<js>"     JavaScript to run at the end; its result is printed (repeatable)
//                      click('css'), type('css', 'text') and press('Enter') use the real mouse and
//                      keys; an --eval that is only reload() loads the page again
//    --shot <file.png> save a screenshot (only when someone will really look at it)
//    --size <WxH>      window size (default 800x450 - small = less work for the computer)
//    --timeout <s>     hard limit for the whole run (default 90). The browser is closed at the end, always.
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
import { pathToFileURL } from "node:url"

const args = process.argv.slice(2)
const opt = { wait: 10, until: "", evals: [], shot: "", size: "800x450", timeout: 90, gpu: false, target: "" }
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
  else if (a === "--help" || a === "-h") { usage(); process.exit(0) }
  else if (!opt.target) opt.target = a
}
function usage() {
  console.log('Usage: node page-check.mjs <file or URL> [--wait 10] [--until "js"] [--eval "js"] [--shot out.png] [--size 800x450] [--timeout 90] [--gpu]')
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
const report = { loaded: "", until: "", exceptions: [], consoleErrors: [], failed: [], evals: [], shot: "", running: "" }
function short(s, n = 300) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n) + "..." : s }
function answer(s, n = 2500) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n) + `... (cut: ${s.length} characters in all, return less)` : s }
function finish(problem) {
  const out = [`PAGE CHECK: ${url}`]
  if (problem) out.push(`PROBLEM: ${problem}`)
  out.push(`loaded: ${report.loaded || "no"}`)
  if (opt.until) out.push(`until ${opt.until}: ${report.until || "not reached"}`)
  out.push(`uncaught errors: ${report.exceptions.length}`, ...report.exceptions.slice(0, 8).map((x) => "  - " + x))
  out.push(`console errors: ${report.consoleErrors.length}`, ...report.consoleErrors.slice(0, 8).map((x) => "  - " + x))
  if (report.failed.length) out.push(`failed downloads: ${report.failed.length}`, ...report.failed.slice(0, 6).map((x) => "  - " + x))
  for (const e of report.evals) out.push(`eval ${e}`)
  if (report.running) out.push(`eval ${report.running}`)
  if (report.shot) out.push(`screenshot: ${report.shot}`)
  closeBrowser()
  out.push(`browser: closed (ran ${secs()} s)`)
  console.log(out.join("\n"))
  process.exit(problem ? 1 : 0)
}
// At the limit: say what was still running, keep the results so far, and still take the picture.
const hard = setTimeout(async () => {
  await Promise.race([shoot().catch(() => {}), sleep(5000)])
  finish(`hard time limit of ${opt.timeout} s reached` + (report.running ? " while a check was still running (its line is below)" : ""))
}, opt.timeout * 1000)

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

async function shoot() {
  if (!opt.shot || !ws || report.shot) return
  const r = await send("Page.captureScreenshot", { format: "png" })
  const f = path.resolve(opt.shot)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, Buffer.from(r.data, "base64"))
  report.shot = f
}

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
  // A window can't be narrower than 500: a phone's width has to be set here.
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: W < 500 })
  await send("Page.navigate", { url })
  const loadLimit = Date.now() + Math.min(60, opt.timeout - 5) * 1000
  while (!loaded && Date.now() < loadLimit) await sleep(100)
  report.loaded = loaded ? `yes, after ${secs()} s` : "NO (the page did not finish loading)"

  // Real input for the checks. A made-up key event does not submit a form or type into a field, so checks that
  // used one said nothing about what the user will see.
  const KEYS = { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, " ": 32, Space: 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34 }
  const act = {
    async click({ x, y }) {
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y })
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 })
    },
    async type({ text }) { await send("Input.insertText", { text }) },
    async press({ key }) {
      const parts = String(key).split("+"), name = parts.pop() || "+", k = name === "Space" ? " " : name
      const has = (re) => parts.some((p) => re.test(p))
      const modifiers = (has(/^alt$/i) ? 1 : 0) | (has(/^(ctrl|control)$/i) ? 2 : 0) | (has(/^(meta|cmd)$/i) ? 4 : 0) | (has(/^shift$/i) ? 8 : 0)
      const text = modifiers & 7 ? undefined : k === "Enter" ? "\r" : k.length === 1 ? k : undefined
      const code = KEYS[k] || (k.length === 1 ? k.toUpperCase().charCodeAt(0) : /^F\d+$/.test(k) ? 111 + Number(k.slice(1)) : 0)
      const at = { key: k, code: /^[a-z]$/i.test(k) ? "Key" + k.toUpperCase() : /^\d$/.test(k) ? "Digit" + k : k === " " ? "Space" : k, windowsVirtualKeyCode: code, modifiers }
      await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...at, ...(text ? { text } : {}) })
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...at })
    },
  }
  on("Runtime.bindingCalled", async (p) => {
    if (p.name !== "__pageCheck") return
    let id = 0, problem = ""
    try { const m = JSON.parse(p.payload); id = m.id; await act[m.what](m) } catch (e) { problem = String((e && e.message) || e) }
    send("Runtime.evaluate", { expression: `window.__pageCheckDone && window.__pageCheckDone(${id}, ${JSON.stringify(problem)})`, contextId: p.executionContextId }).catch(() => {})
  })
  await send("Runtime.addBinding", { name: "__pageCheck" })
  // Known only inside a check, so nothing of the page's own is hidden or replaced.
  const HANDS = `const { click, type, press } = window.__pageCheckHands || (window.__pageCheckHands = (() => {
    const open = new Map(); let n = 0
    window.__pageCheckDone = (id, problem) => { const w = open.get(id); open.delete(id); if (w) setTimeout(() => problem ? w[1](new Error(problem)) : w[0](true), 30) }
    const ask = (what, more) => new Promise((yes, no) => { open.set(++n, [yes, no]); window.__pageCheck(JSON.stringify({ id: n, what, ...more })) })
    const find = (x) => { const e = typeof x === "string" ? document.querySelector(x) : x; if (!e) throw new Error("nothing on the page matches " + x); return e }
    const click = async (x) => {
      const e = find(x); e.scrollIntoView({ block: "center", inline: "center", behavior: "instant" })
      const r = e.getBoundingClientRect(), at = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      if (!r.width || !r.height) throw new Error("this is not visible, a user can't click it: " + x)
      const top = document.elementFromPoint(at.x, at.y)
      if (top && top !== e && !e.contains(top) && !top.contains(e) && !(e.getRootNode() !== document)) throw new Error("a user can't click " + x + ": it is covered by <" + top.tagName.toLowerCase() + (top.id ? " id=" + top.id : "") + ">")
      return ask("click", at)
    }
    const type = async (x, text) => { const e = find(x); e.focus(); if (e.select) e.select(); return ask("type", { text: String(text) }) }
    return { click, type, press: (key) => ask("press", { key: String(key) }) }
  })());`
  const run = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, timeout: 10000 })
    // Only code that could not be read at all: one that ran and then failed (JSON.parse) must not run a second time.
    const d = r.exceptionDetails
    return d && !/in promise/.test(d.text || "") && /SyntaxError/.test((d.exception && d.exception.className) || "") ? { syntax: r } : r
  }
  // An expression, a few statements with a return, or a function (which is then called: written down and not called, it only gave "{}").
  const evaluate = async (expr) => {
    const call = "; return typeof __v === 'function' ? await __v() : __v"
    let r = await run(`(async () => { ${HANDS} const __v = await (${expr}\n)${call} })()`)
    const wrapped = () => run(`(async () => { ${HANDS} ${expr}\n })()`)
    if (r.syntax) r = /\b(?:return|await|click|type|press)\b/.test(expr) ? await wrapped() : await run(expr)
    if (r.syntax) r = await wrapped()
    if (r.syntax) r = r.syntax
    if (r.exceptionDetails) return "ERROR: " + short(String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).replace(/\n\s+at [\s\S]*$/, ""), 200)
    const v = r.result ? (r.result.value !== undefined ? r.result.value : r.result.description) : undefined
    return v === undefined ? "undefined" : answer(typeof v === "string" ? v : JSON.stringify(v))
  }
  if (opt.until) {
    const limit = started + (opt.timeout - 5) * 1000
    while (Date.now() < limit) {
      const v = await evaluate(`Boolean(${opt.until})`)
      if (v === "true") { report.until = `yes, after ${secs()} s`; break }
      await sleep(500)
    }
  } else await sleep(opt.wait * 1000)
  for (const e of opt.evals) {
    const from = Date.now()
    report.running = `${short(e, 80)} => NOT FINISHED at the time limit (check ${report.evals.length + 1} of ${opt.evals.length}, started after ${secs()} s): a loop or an await in it takes too long`
    const again = /^\s*(?:await\s+)?(?:(?:window\.)?location\.)?reload\(\)\s*;?\s*$/.test(e)
    if (again) {
      loaded = false
      await send("Page.reload")
      while (!loaded && Date.now() < started + (opt.timeout - 2) * 1000) await sleep(100)
      await sleep(300)
    }
    const v = again ? (loaded ? "the page was loaded again" : "ERROR: the page did not finish loading again") : await evaluate(e), took = (Date.now() - from) / 1000
    report.running = ""
    report.evals.push(`${short(e, 80)} => ${v}${took > 5 ? ` (took ${took.toFixed(0)} s)` : ""}`)
  }
  await shoot()
  clearTimeout(hard)
  finish(report.exceptions.length || !loaded ? "the page has errors (listed below)"
    : opt.until && !report.until ? "the --until condition never became true" : "")
}
main().catch((e) => finish(String(e && e.message || e)))
