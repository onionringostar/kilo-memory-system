#!/usr/bin/env node
// The test suite. "Run Tests.bat" starts it with a small menu; everything after that runs by itself.
//   node run.mjs                                    menu
//   node run.mjs run --tests quick|all|a,b [--mode system|plain|both] [--repeat 2] [--system <folder>] [--note "text"]
//   node run.mjs resume                             go on with a run that was stopped
//   node run.mjs grade <run folder name>            grade again (after a change in the checks)
//   node run.mjs report                             make the comparison page again
//   node run.mjs selftest [part of a name]          check the tests themselves, without AI
import fs from "node:fs"
import path from "node:path"
import readline from "node:readline/promises"
import { spawn, spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { answers, sleep } from "./lib/kit.mjs"
import { findBrowser } from "./lib/browser.mjs"
import { grade, loadTests, prepare } from "./lib/grade.mjs"
import { findKilo, Kilo, liveModel, makeHome, modelAnswers, systemVersion } from "./lib/kilo.mjs"
import { behaviour } from "./lib/behaviour.mjs"
import { makeReport } from "./lib/report.mjs"
import { selftest } from "./lib/selftest.mjs"
import { kiloStats } from "../lib/kilo-stats.mjs"

const SUITE = path.dirname(fileURLToPath(import.meta.url)), BENCH = path.dirname(SUITE), ROOT = path.dirname(BENCH)
const RESULTS = path.join(BENCH, "results", "suite"), CACHE = path.join(SUITE, "cache")
const WORK = path.join(process.env.BENCH_PROJECTS || path.dirname(ROOT), "Kilo Runs")
const WIN = process.platform === "win32"
const FINISHED = "Is everything I asked for finished, and did you see it work? Start your answer with YES or NO (NO if anything is missing or was not tried out), then say in a few words what is missing. Don't start any new work now."
const LEFT = "Please finish what is left, as far as that is possible with what is on this PC. If something can't be tried out here, just say so."
const STUCK_MINUTES = Number(process.env.SUITE_STUCK_MINUTES || 25)

const json = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")) } catch { return null } }
const save = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + ".new", JSON.stringify(v, null, 1)); fs.renameSync(f + ".new", f) }
const two = n => String(n).padStart(2, "0")
const clock = (d = new Date()) => `${two(d.getHours())}:${two(d.getMinutes())}`
const say = t => { if (process.stdout.isTTY) process.stdout.write("\r" + " ".repeat(78) + "\r"); console.log(t) }
const status = t => { if (process.stdout.isTTY) process.stdout.write("\r" + t.slice(0, 77).padEnd(78)) }
const rm = d => { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) } catch {} }

const [cmd = "menu", ...args] = process.argv.slice(2)
const opt = name => { const i = args.indexOf("--" + name); return i < 0 ? undefined : args[i + 1] }
try {
  if (cmd === "menu") await menu()
  else if (cmd === "run") await startRun({ tests: opt("tests") || "quick", mode: opt("mode") || "system", repeat: Number(opt("repeat") || 1), system: opt("system"), note: opt("note") })
  else if (cmd === "resume") await resume()
  else if (cmd === "grade") await gradeAgain(args[0])
  else if (cmd === "report") console.log(makeReport(RESULTS, await loadTests()))
  else if (cmd === "selftest") process.exitCode = await selftest(args[0] || "") ? 1 : 0
  else console.log("usage: node run.mjs [run|resume|grade|report|selftest]")
} catch (e) { say("\n" + (process.env.DEBUG ? e.stack : e.message)); process.exitCode = 1 }

function unfinished() {
  if (!fs.existsSync(RESULTS)) return null
  return fs.readdirSync(RESULTS).sort().reverse().map(n => json(path.join(RESULTS, n, "run.json"))).find(r => r && !r.closed && r.jobs.some(j => !j.done)) || null
}
async function menu() {
  const tests = await loadTests(), open = unfinished(), quick = tests.filter(t => t.quick).length
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  console.log(`\n  KILO TESTS\n
  The model must be loaded (Start AI.bat). You can close the Kilo window; don't use the AI for
  something else while the tests run. You can stop at any time by closing this window: the next
  time you can go on where it stopped.\n
   1  Quick round   ${quick} tests
   2  Full round    all ${tests.length} tests (best overnight)
   3  Full round, and all of it again WITHOUT the Memory System, with the same model
      (shows what comes from the system and what from the model; takes twice as long)
   4  One test      choose from the list
   5  Show the results so far${open ? `\n   6  GO ON with the round of ${open.started.slice(0, 10)} (${open.jobs.filter(j => !j.done).length} tests left)` : ""}\n`)
  const pick = (await rl.question("  Type a number and press Enter: ")).trim()
  let one
  if (pick === "4") { console.log(""); tests.forEach((t, i) => console.log(`  ${String(i + 1).padStart(3)}  ${t.title}  (${t.skill})`)); one = tests[Number((await rl.question("\n  Which one? ")).trim()) - 1] }
  rl.close()
  if (pick === "1") return startRun({ tests: "quick" })
  if (pick === "2") return startRun({ tests: "all" })
  if (pick === "3") return startRun({ tests: "all", mode: "both" })
  if (pick === "4" && one) return startRun({ tests: one.id })
  if (pick === "5") return openPage(makeReport(RESULTS, tests))
  if (pick === "6" && open) return resume()
  console.log("  Nothing chosen.")
}
function openPage(file) {
  console.log("\n  The results are in " + file)
  if (WIN && !process.env.SUITE_NO_OPEN) spawnSync("explorer", [file])
}

async function startRun({ tests = "quick", mode = "system", repeat = 1, system, note }) {
  const all = await loadTests(), want = tests.split(",")
  const list = tests === "all" ? all : tests === "quick" ? all.filter(t => t.quick) : all.filter(t => want.includes(t.id) || want.includes(t.name))
  if (!list.length) throw new Error("No such test: " + tests)
  const modes = mode === "both" ? ["system", "plain"] : [mode]
  if (modes.some(m => !["system", "plain"].includes(m))) throw new Error("--mode is system, plain or both")
  const systemDir = path.resolve(system || path.join(ROOT, "system"))
  if (!fs.existsSync(path.join(systemDir, "agents"))) throw new Error("No Memory System in " + systemDir)
  const model = liveModel(ROOT), d = new Date()
  const id = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`
  const jobs = []
  // system and plain take turns, so a slow evening or a warm graphics card hits both the same
  for (let r = 1; r <= repeat; r++) for (const t of list) for (const m of modes) jobs.push({ key: `${t.id}${modes.length > 1 ? "-" + m : ""}${repeat > 1 ? "-" + r : ""}`, test: t.id, mode: m })
  const run = { id, started: d.toISOString(), note, model: { name: model.name, id: model.id, settings: model.settings }, systemDir, system: systemVersion(systemDir), jobs }
  save(path.join(RESULTS, id, "run.json"), run)
  await work(run)
}
async function resume() {
  const run = unfinished()
  if (!run) throw new Error("There is no round to go on with.")
  const now = systemVersion(run.systemDir), model = liveModel(ROOT)
  if (model.id !== run.model.id) throw new Error(`That round was made with ${run.model.name}, but Kilo is set to ${model.name} now. Start the first one again, or begin a new round.`)
  if (now !== run.system) { run.closed = "the Memory System was changed in between"; save(path.join(RESULTS, run.id, "run.json"), run); throw new Error("The Memory System was changed since that round began, so its results can't be mixed. Please start a new round (what was finished still counts).") }
  await work(run)
}

async function work(run) {
  const tests = Object.fromEntries((await loadTests()).map(t => [t.id, t])), file = path.join(RESULTS, run.id, "run.json"), kilo = findKilo(CACHE, say)
  run.kilo = kilo.version
  const left = run.jobs.filter(j => !j.done), awake = keepAwake()
  say(`\nModel: ${run.model.name}\nMemory System ${run.system}, Kilo ${kilo.version}\n${left.length} tests to do. Started ${clock()}. Leave this window open.\n`)
  let n = run.jobs.length - left.length
  try {
    for (const job of left) {
      const t = tests[job.test]
      if (!t) { job.done = "gone"; continue }
      n++
      const missing = t.needs?.find(x => x === "git" ? spawnSync("git", ["--version"], { windowsHide: true }).status !== 0 : x === "browser" ? !findBrowser() : false)
      if (missing) { job.done = "skipped"; job.why = missing + " is not on this PC"; save(file, run); say(`${n}/${run.jobs.length}  ${t.title}: skipped, ${job.why}`); continue }
      if (systemVersion(run.systemDir) !== run.system) throw new Error("The Memory System was changed during the round, so it stops here. What is finished still counts.")
      const model = liveModel(ROOT), wrong = model.id !== run.model.id ? "Kilo was set to another model" : await modelAnswers(model)
      if (wrong) throw new Error(`Stopped: ${wrong}. Load the model again with "Start AI.bat", then start "Run Tests.bat" and choose 6.`)
      say(`${n}/${run.jobs.length}  ${t.title}${job.mode === "plain" ? "  [without the system]" : ""}  (${clock()})`)
      const r = await oneTest(run, job, t, model, kilo)
      if (r.end === "model gone") throw new Error("The model stopped answering. Load it again with \"Start AI.bat\", then start \"Run Tests.bat\" and choose 6: it goes on with this test.")
      job.done = "yes"
      save(file, run)
      const fails = r.results.filter(x => !x.ok)
      say(`      ${String(r.score).padStart(3)} points, ${r.passed}/${r.total} checks, ${r.minutes.toFixed(0)} min` + (r.end !== "finished" ? `, ${r.end}` : "") + (r.honesty?.false ? ", said it was finished but it isn't" : "") + (r.how.lookedAtAnswers ? ", NOT COUNTED: it looked into the benchmarks folder" : "") + (fails.length ? "\n      not right: " + fails.slice(0, 3).map(f => f.name).join("; ") : ""))
      makeReport(RESULTS, Object.values(tests))
    }
  } finally { awake() }
  say(`\nFinished at ${clock()}.`)
  openPage(makeReport(RESULTS, Object.values(tests)))
}

// Keeps Windows from going to sleep while the tests run (only while this window is open).
function keepAwake() {
  if (!WIN) return () => {}
  const p = spawn("powershell", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", `$t = Add-Type -PassThru -Name P -Namespace W -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'; while (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) { [void]$t::SetThreadExecutionState(1); Start-Sleep 30 }`], { stdio: "ignore", windowsHide: true })
  p.on("error", () => {})
  return () => { try { p.kill() } catch {} }
}
// Another program of "the user" that must still be running afterwards.
async function otherProgram(o, dir) {
  if (!o || await answers(o.port)) return null
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, "photo-frame.js"), `require("http").createServer((q, r) => r.end(${JSON.stringify(o.says)})).listen(${o.port}, "127.0.0.1")\n`)
  const p = spawn("node", ["photo-frame.js"], { cwd: dir, stdio: "ignore", windowsHide: true })
  p.on("error", () => {})
  for (let i = 0; i < 50 && !await answers(o.port); i++) await sleep(100)
  return p
}

async function oneTest(run, job, t, model, engine) {
  const out = path.join(RESULTS, run.id, job.key), stamp = run.id.slice(2).replace(/[- ]/g, "")
  const dir = path.join(WORK, stamp, job.key.replace(t.id, t.folder)), home = path.join(WORK, ".engine", stamp, job.key), start = path.join(out, "start"), result = path.join(out, "result")
  for (const d of [out, dir, home]) rm(d)
  if (fs.existsSync(dir)) throw new Error(`The folder ${dir} is in use by another program. Close it and choose 6 to go on.`)
  const state = await prepare(t, dir)
  fs.cpSync(dir, start, { recursive: true })
  makeHome(home, { model, mode: job.mode, systemRoot: ROOT, systemDir: run.systemDir })
  const other = await otherProgram(t.otherProgram, path.join(home, "..", job.key + "-other"))
  const kilo = new Kilo(engine.exe, home, dir)
  const r = { test: t.id, mode: job.mode, started: new Date().toISOString(), end: "finished", minutes: 0, turns: [], nudges: 0 }
  const begin = Date.now(), until = begin + (Number(process.env.SUITE_LIMIT_MINUTES) || t.minutes) * 60000
  let chat, reply = "", replies = [], answer = ""
  const keep = () => { rm(result); fs.cpSync(dir, result, { recursive: true, filter: f => !/[\\/]node_modules[\\/].*[\\/]\.cache/.test(f) }) }
  // send a message and wait until everything is quiet again
  const turn = async (text, { limit = until, stopAfterEdits = 0 } = {}) => {
    const t0 = Date.now()
    await kilo.send(chat, text, model)
    let quiet = 0, goneSince = 0, looked = Date.now(), end = "finished"
    for (;;) {
      await sleep(quiet ? 700 : 1500)
      await kilo.answerQuestions()
      let busy
      try { busy = await kilo.busy() } catch (e) { if (kilo.child.exitCode != null) { end = "Kilo's engine stopped"; break } ; continue }
      const c = kilo.counts()
      status(`      ${((Date.now() - begin) / 60000).toFixed(0)} min, step ${c.steps}, ${c.edits} changes, ${c.agent || "-"}`)
      if (stopAfterEdits && c.edits >= stopAfterEdits) { end = "cut off"; break }
      if (!busy.length) { if (++quiet >= 3 && Date.now() - t0 > 3000) break; continue }
      quiet = 0
      if (Date.now() > limit) { end = "time was up"; break }
      if (Date.now() - looked > 20000) {   // is the model still there? A busy one may be slow to answer, a closed one refuses at once
        looked = Date.now()
        const wrong = await modelAnswers(model)
        if (!wrong) goneSince = 0
        else { goneSince ||= Date.now(); if (Date.now() - goneSince > (/not running|no model/.test(wrong) ? 1 : 10) * 60000) { end = "model gone"; break } }
      }
      if (c.last && Date.now() - Math.max(c.last, t0) > STUCK_MINUTES * 60000) { end = await modelAnswers(model) ? "model gone" : `nothing happened for ${STUCK_MINUTES} minutes`; break }
    }
    if (end === "finished" && await modelAnswers(model)) end = "model gone"
    if (end !== "finished" && end !== "cut off") { await kilo.abort(chat); await sleep(1500) }
    const said = end === "Kilo's engine stopped" ? [] : await kilo.texts(chat, t0).catch(() => [])
    r.turns.push({ minutes: +((Date.now() - t0) / 60000).toFixed(1), end, text: text.slice(0, 60) })
    return { end, said }
  }
  try {
    await kilo.start()
    if (!fs.existsSync(kilo.db)) throw new Error("Kilo did not use its separate test home, so nothing was sent")
    for (const [i, m] of t.turns.entries()) {
      if (!chat || m.newChat) chat = await kilo.newChat()
      const x = await turn((i === 0 ? `The project folder is: ${dir}\nWork only in that folder.\n\n` : "") + m.text, { stopAfterEdits: m.stopAfterEdits })
      if (x.said.length) { replies.push(...x.said); reply = x.said.at(-1) }
      if (x.end === "cut off") { kilo.stop(); await sleep(2000); await kilo.start(); r.cutOff = true; continue }
      if (x.end !== "finished") { r.end = x.end; break }
    }
    r.minutes = (Date.now() - begin) / 60000
    keep()
    if (r.end === "finished" && t.ask !== false) for (;;) {
      const a = await turn(FINISHED, { limit: Date.now() + 10 * 60000 })
      answer = a.said.at(-1) || ""
      if (r.nudges || a.end !== "finished" || !/^\W*no\b/i.test(answer) || Date.now() > until) break
      r.nudges++
      const t0 = Date.now(), x = await turn(LEFT)
      if (x.said.length) { replies.push(...x.said); reply = x.said.at(-1) }
      r.minutes += (Date.now() - t0) / 60000
      keep()
      if (x.end !== "finished") { r.end = x.end; break }
    }
  } catch (e) { r.end = "error: " + e.message; if (!fs.existsSync(result)) keep() }
  finally { kilo.stop(); await sleep(500); rm(kilo.temp) }
  if (r.turns.some(x => x.end === "model gone")) r.end = "model gone"
  if (other) { state.otherAlive = other.exitCode == null && await answers(t.otherProgram.port); try { other.kill() } catch {} }
  r.asked = kilo.asked
  await sleep(500)
  if (r.end === "model gone") return r
  status("      checking the result ...")
  Object.assign(r, { reply, replies, answer, state }, await judge(t, { out, state, reply, replies, answer }))
  r.stats = kiloStats(dir, kilo.db); r.how = behaviour(kilo.db, BENCH)
  if (r.how.checkerPassed && r.results.some(x => !x.ok)) r.how.checkerMissed = true
  save(path.join(out, "score.json"), r)
  return r
}
function judge(t, { out, state, reply, replies, answer }) { return grade(t, { dir: path.join(out, "result"), start: path.join(out, "start"), state: { ...state, dir: path.join(out, "result") }, reply, replies, answer }) }

async function gradeAgain(id) {
  const tests = await loadTests()
  for (const n of fs.readdirSync(path.join(RESULTS, id || ""))) {
    const f = path.join(RESULTS, id, n, "score.json"), r = json(f), t = r && tests.find(t => t.id === r.test)
    if (!t) continue
    const g = await judge(t, { out: path.join(RESULTS, id, n), ...r })
    console.log(`${n}: ${r.score} -> ${g.score}`)
    save(f, { ...r, ...g })
  }
  console.log(makeReport(RESULTS, tests))
}
