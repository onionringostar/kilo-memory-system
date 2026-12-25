// What the menu needs: the user's models, what is already tested, loading and closing a model, and the pause keys.
import fs from "node:fs"
import net from "node:net"
import path from "node:path"
import readline from "node:readline"
import { spawn, execFileSync } from "node:child_process"
import { sleep } from "./kit.mjs"
import { LIVE_CONFIG, liveModel, modelAnswers } from "./kilo.mjs"

const WIN = process.platform === "win32"
const json = f => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\ufeff/, "")) } catch { return null } }

export function myModels(root) {
  const cfg = json(path.join(root, "settings", "models.json")) || json(path.join(root, "system", "templates", "models.json"))
  if (!cfg?.models) throw new Error("settings\\models.json could not be read.")
  return Object.entries(cfg.models).map(([key, m]) => ({ key, label: m.label || key }))
}

// The tests that already have a result, for this model with the system as it is now: test id -> { score, minutes }
export function tested(RESULTS, label, mode, system) {
  const done = new Map()
  for (const id of fs.existsSync(RESULTS) ? fs.readdirSync(RESULTS).sort() : []) {
    const run = json(path.join(RESULTS, id, "run.json"))
    if (run?.model?.name !== label || (mode === "system" && run.system !== system)) continue
    for (const job of run.jobs) {
      const s = job.done === "yes" && job.mode === mode && json(path.join(RESULTS, id, job.key, "score.json"))
      if (s && !s.how?.lookedAtAnswers && !/^(error|Kilo's engine stopped)/.test(s.end)) done.set(s.test, s)
    }
  }
  return done
}

// Loads a model the way "Start AI.bat" does, in its own window. close() shuts only what was started here.
export async function loadModel(root, pick, ctl, say) {
  try {
    const now = liveModel(root)
    if (!await modelAnswers(now)) {
      if (now.name !== pick.label) throw Object.assign(new Error(`Another model is loaded right now (${now.name}). Close its "AI engine" window, then try again.`), { stop: true })
      say("This model is already loaded, so it is used. Close its \"AI engine\" window yourself when you want the PC back.")
      return { ours: false, close: async () => {} }
    }
  } catch (e) { if (e.stop) throw e }
  const script = path.join(root, "system", "start-ai.ps1"), since = Date.now() - 2000, test = process.env.SUITE_START_CMD
  const child = test ? spawn(test, [pick.key], { shell: true, detached: true, stdio: "ignore" })
    : spawn("cmd", ["/d", "/c", "start", "AI engine", "/wait", "powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, pick.key], { stdio: "ignore" })
  let closed = false, failed
  child.on("error", e => { failed = e })
  const running = () => child.exitCode == null && child.signalCode == null && !failed
  const kill = () => {   // also runs while the window is being closed, so it must not wait for anything
    if (closed) return
    closed = true
    if (!running()) return
    try { WIN ? execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }) : process.kill(-child.pid, "SIGKILL") } catch {}
  }
  process.on("exit", kill)
  const loaded = { ours: true, kill, close: async () => {
    kill()
    let url
    try { url = liveModel(root) } catch { return }
    for (let i = 0; i < 30 && await modelAnswers(url) !== "the model server is not running"; i++) await sleep(1000)
  } }
  ctl.model = loaded
  say(`Loading ${pick.label}. Its own "AI engine" window opens; leave it open. This takes a few minutes.\nIf that window shows a red message, press S here.`)
  for (;;) {
    if (ctl.now) { await loaded.close(); return null }
    if (!running()) throw new Error("The AI engine window closed before the model was ready. Try again, or start the model with \"Start AI.bat\" to see what is wrong.")
    let fresh = false
    try { fresh = fs.statSync(path.join(LIVE_CONFIG, "kilo.json")).mtimeMs >= since } catch {}
    if (fresh) try { const m = liveModel(root); if (m.name === pick.label && !await modelAnswers(m)) break } catch {}
    if (Date.now() - since > 45 * 60000) { await loaded.close(); throw new Error("The model did not load within 45 minutes.") }
    await sleep(2000)
  }
  const settle = Number(process.env.SUITE_SETTLE_SECONDS ?? 60)   // "Start AI" still does its own quick check of the model
  for (let i = 0; i < settle && !ctl.now; i++) await sleep(1000)
  if (ctl.now) { await loaded.close(); return null }
  return loaded
}

export function pauseKeys(ctl, say, quit) {
  if (!process.stdin.isTTY) return () => {}
  const on = (ch, key) => {
    if (key?.ctrl && key.name === "c") return quit()
    const k = String(ch || "").toLowerCase()
    if (k === "p" && !ctl.now) { ctl.after = !ctl.after; say(ctl.after ? "  >> Will pause when this test is finished. Press P again to carry on instead." : "  >> Carrying on, no pause.") }
    if (k === "s" && !ctl.now) { ctl.now = true; say("  >> Stopping now ...") }
  }
  readline.emitKeypressEvents(process.stdin)
  process.stdin.setRawMode(true)
  process.stdin.on("keypress", on).resume()
  return () => { process.stdin.off("keypress", on); process.stdin.setRawMode(false); process.stdin.pause() }
}

// Only one window may run tests at a time. The lock goes away by itself when the program ends.
export function onlyOne(port = Number(process.env.SUITE_LOCK_PORT || 47613)) {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once("error", () => reject(new Error("Another window is already running tests. Use that one.")))
    s.listen(port, "127.0.0.1", () => { s.unref(); resolve(() => new Promise(r => s.close(r))) })
  })
}
