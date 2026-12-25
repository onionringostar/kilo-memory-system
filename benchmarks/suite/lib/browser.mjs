// A hidden Edge/Chrome for checks of web pages: real clicks and key presses, own profile, always closed.
import fs from "node:fs"
import path from "node:path"
import { spawn, execFileSync } from "node:child_process"
import { sleep, tmp } from "./kit.mjs"

export function findBrowser() {
  const e = process.env, pf = e.ProgramFiles || "C:/Program Files", pf86 = e["ProgramFiles(x86)"] || "C:/Program Files (x86)"
  return [e.PAGE_CHECK_BROWSER, `${pf86}/Microsoft/Edge/Application/msedge.exe`, `${pf}/Microsoft/Edge/Application/msedge.exe`,
    `${pf}/Google/Chrome/Application/chrome.exe`, `${pf86}/Google/Chrome/Application/chrome.exe`, `${e.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/opt/pw-browsers/chromium"].find(p => p && fs.existsSync(p)) || ""
}

export async function openPage(url, { width = 1000, height = 700 } = {}) {
  const exe = findBrowser()
  if (!exe) throw new Error("no Edge or Chrome found")
  const profile = tmp("kt-page-")
  const flags = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, `--window-size=${width},${height}`, "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update", "--mute-audio", "--disable-gpu"]
  if (process.platform === "linux") flags.push("--no-sandbox")
  const child = spawn(exe, [...flags, "about:blank"], { stdio: "ignore", detached: process.platform !== "win32", windowsHide: true })
  const close = () => {
    try { process.platform === "win32" ? execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }) : process.kill(-child.pid, "SIGKILL") } catch {}
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
  }
  process.on("exit", close)
  let port
  for (let i = 0; i < 200 && !port; i++) { try { port = parseInt(fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8"), 10) } catch {} if (!port) await sleep(100) }
  if (!port) throw new Error("the browser did not start")
  let page
  for (let i = 0; i < 50 && !page; i++) { try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === "page") } catch {} if (!page) await sleep(100) }
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error("could not connect to the browser")) })
  let n = 0; const waiting = new Map(), errors = []
  let loaded = false
  ws.onmessage = m => {
    const d = JSON.parse(m.data)
    if (d.id) { const w = waiting.get(d.id); waiting.delete(d.id); d.error ? w.j(new Error(d.error.message)) : w.r(d.result) }
    else if (d.method === "Page.loadEventFired") loaded = true
    else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)
    else if (d.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", { accept: true, promptText: "" })
  }
  const send = (method, params = {}) => new Promise((r, j) => { waiting.set(++n, { r, j }); ws.send(JSON.stringify({ id: n, method, params })) })
  await send("Page.enable"); await send("Runtime.enable")
  const p = {
    errors, close,
    async go(u = url) { loaded = false; await send("Page.navigate", { url: u }); for (let i = 0; i < 100 && !loaded; i++) await sleep(50); await sleep(200) },
    async size(w, h, mobile = false) { await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile }); await sleep(200) },
    async eval(js) { const r = await send("Runtime.evaluate", { expression: js, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split("\n")[0] || r.exceptionDetails.text); return r.result.value },
    async click(sel) {
      const b = await p.eval(`(()=>{const e=${sel.startsWith("(") ? sel : `document.querySelector(${JSON.stringify(sel)})`};if(!e)return null;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2,w:r.width}})()`)
      if (!b || !b.w) throw new Error(`nothing to click at ${sel}`)
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: b.x, y: b.y, button: "left", clickCount: 1 })
      await sleep(120)
    },
    async type(text) { await send("Input.insertText", { text }); await sleep(40) },
    async fill(sel, text) { await p.click(sel); await p.eval(`document.querySelector(${JSON.stringify(sel)}).select?.()`); await send("Input.insertText", { text }); await sleep(40) },
    async key(key, code = key, vk = { Enter: 13, Escape: 27, Tab: 9 }[key] || 0) {
      await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk, ...(key === "Enter" ? { text: "\r" } : {}) })
      await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk }); await sleep(120)
    },
  }
  await p.go()
  return p
}
