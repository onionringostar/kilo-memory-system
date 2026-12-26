// Self-test for the Memory System plugin (for maintainers). Run:  node system/tests/test-plugin.mjs
// It builds a throw-away Memory System folder in your temp directory, drives the plugin the way Kilo does,
// and checks the results. The GitHub backup part uses a fake "gh" and a local folder instead of github.com.
// Nothing on your PC is touched and nothing is uploaded.
import fs from "node:fs"
import os from "node:os"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(here, "..")
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "memsys-test-"))
const HOME = path.join(tmp, "home")
const PROJ = path.join(tmp, "proj", "my-app")
const BARE = path.join(tmp, "bare")
const fwd = (p) => p.replace(/\\/g, "/")
for (const d of [HOME + "/settings", HOME + "/system", HOME + "/memory", PROJ, BARE]) fs.mkdirSync(d, { recursive: true })
fs.cpSync(SRC + "/rules", HOME + "/system/rules", { recursive: true })
fs.cpSync(SRC + "/templates", HOME + "/system/templates", { recursive: true })
fs.cpSync(SRC + "/tools", HOME + "/system/tools", { recursive: true })
fs.writeFileSync(HOME + "/memory/about-me.md", "# About me\n- I like tea\n")
process.env.MEMORY_SYSTEM_HOME = fwd(HOME)

// Kilo normally provides the "tool" helper (with the zod schema library). The test uses a tiny stand-in.
const shim = path.join(tmp, "tool-shim.mjs")
fs.writeFileSync(shim, `
const chain = () => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : () => chain()), apply: () => chain() })
export function tool(input) { return input }
tool.schema = chain()
`)
process.env.MEMORY_PLUGIN_TOOL_URL = pathToFileURL(shim).href

// Fake gh: a small node script, so it runs on Windows too.
const bin = path.join(tmp, "bin")
fs.mkdirSync(bin)
fs.writeFileSync(path.join(bin, "fake-gh.mjs"), `
import fs from "node:fs"; import { execFileSync } from "node:child_process"
const a = process.argv.slice(2), BARE = ${JSON.stringify(fwd(BARE))}
if (a[0] === "--version") { console.log("gh fake"); process.exit(0) }
const k = a[0] + " " + a[1]
if (k === "auth status" || k === "auth setup-git") process.exit(0)
if (k === "api user") { console.log("tester"); process.exit(0) }
if (k === "repo view") process.exit(fs.existsSync(BARE + "/" + a[2] + ".git") ? 0 : 1)
if (k === "repo create") { fs.mkdirSync(BARE + "/" + a[2] + ".git", { recursive: true }); execFileSync("git", ["init", "-q", "--bare", "-b", "main", BARE + "/" + a[2] + ".git"]); process.exit(0) }
console.error("unexpected: " + a.join(" ")); process.exit(1)
`)
// The plugin is pointed at the fake gh explicitly and never falls back to a real, signed-in gh.
if (process.platform === "win32") { fs.writeFileSync(path.join(bin, "gh.cmd"), `@node "%~dp0fake-gh.mjs" %*\r\n`); process.env.MEMORY_GH_PATH = path.join(bin, "gh.cmd") }
else { fs.writeFileSync(path.join(bin, "gh"), `#!/bin/sh\nexec node "$(dirname "$0")/fake-gh.mjs" "$@"\n`, { mode: 0o755 }); process.env.MEMORY_GH_PATH = path.join(bin, "gh") }
process.env.PATH = bin + path.delimiter + process.env.PATH
process.env.MEMORY_GITHUB_URL_BASE = "file://" + fwd(BARE) + "/"
process.env.MEMORY_PUSH_DELAY_MS = "600"
fs.writeFileSync(HOME + "/settings/github-backup.json", '{"enabled": true}')

let failed = 0
const ok = (cond, name) => { console.log((cond ? "  PASS  " : "  FAIL  ") + name); if (!cond) failed++ }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const read = (p) => { try { return fs.readFileSync(p, "utf8") } catch { return "" } }

const plugin = (await import(pathToFileURL(SRC + "/kilo-config/plugin/memory-system.js").href)).default
const sessions = { s1: {}, kid: { parentID: "s1" } }
const ctx = { directory: PROJ, client: { session: {
  get: async ({ path: { id } }) => ({ data: sessions[id] || {} }),
  promptAsync: async ({ body }) => { ctx.nudges.push(body.parts[0].text) },
  messages: async () => ({ data: [] }),
} }, nudges: [] }
const h = await plugin.server(ctx)
const P = `${HOME}/memory/projects/my-app`
const sysFor = async (id) => { const o = { system: [] }; await h["experimental.chat.system.transform"]({ sessionID: id }, o); return o.system.join("\n") }
const say = (id, agent, text) => h["chat.message"]({ sessionID: id, agent }, { parts: [{ type: "text", text }] })
const idle = (id) => h.event({ event: { type: "session.idle", properties: { sessionID: id } } })
const reply = (id, text) => h["experimental.text.complete"]({ sessionID: id }, { text })
const T = (args) => h.tool.tasks.execute(args, { sessionID: "s1" })
const M = (args) => h.tool.memory.execute(args, { sessionID: "s1" })

console.log("Projects and memory")
ok(fs.existsSync(`${P}/memory.md`), "project memory file is created for a new folder")
ok(h.tool && h.tool.tasks && h.tool.memory, "the tasks and memory tools are available")
await say("s1", "coordinator", "build the thing")
let text = await sysFor("s1")
ok(text.includes("I like tea"), "about-me is loaded into the AI's instructions")
ok(/Task list/.test(text) && /Lessons/.test(text), "the memory block shows the task list and lessons sections")

console.log("Task list")
let r = await T({ action: "start", request: "Make a recipe app with search and dark mode", items: ["recipe search", "dark mode"] })
ok(/Added T1, T2/.test(r), "start saves the request and turns each requirement into a task")
ok(/dark mode/.test(read(`${P}/tasks.md`)) && /word for word/.test(read(`${P}/tasks.md`)), "tasks.md is readable in Notepad with the request word for word")
r = await T({ action: "update", id: 1, status: "done" })
ok(/evidence/.test(r), "a task can't be marked done without evidence")
await T({ action: "update", id: 1, status: "doing" })
r = await T({ action: "update", id: 1, status: "done", note: "checker PASS - search returns results" })
ok(/T1 is now done/.test(r) && /1 task\(s\) still open/.test(r), "done with evidence works and reports what is left")
for (let i = 0; i < 3; i++) { await T({ action: "update", id: 2, status: "doing" }); await T({ action: "update", id: 2, status: "todo", note: "checker FAIL" }) }
r = await T({ action: "update", id: 2, status: "doing" })
ok(/BLOCKED/.test(r) && /blocked/.test(read(`${P}/tasks.json`)), "a task is blocked after 3 failed tries (no endless loops)")
ok(await sysFor("s1") === text, "the memory block stays the same within a chat (keeps the model server's cache valid)")
r = await T({ action: "add", items: ["T2 Dark mode.", "a print button"] })
ok(/Added T3\./.test(r) && /Already on the list.*T2/.test(r), "a task that is already open is not added again, even written as 'T2 Dark mode.'")
r = await T({ action: "start", request: "Make a recipe app with search and dark mode", items: ["recipe search", "dark mode"] })
ok(/already saved/.test(r) && JSON.parse(read(`${P}/tasks.json`)).items.length === 3, "starting the same request again (after a compaction) adds nothing")

{
  const long = "Make the recipe app work offline. Goals:\n1: recipes load without a network\n2: search works offline\n3: STATUS.md says DONE only for goals you checked by running the app\nDeliver build.bat and ASSETS.md. " + "Keep the current look. ".repeat(6)
  await say("s1", "coordinator", long)
  r = await T({ action: "start", request: "Make the app work offline; deliver build.bat", items: ["offline recipes"] })
  const saved = JSON.parse(read(`${P}/tasks.json`)).request
  ok(saved.includes("3: STATUS.md says DONE only") && saved.includes("ASSETS.md"), "start saves the user's own message when the AI's 'word for word' copy is a summary")
  await say("s1", "coordinator", "resume")
  r = await T({ action: "start", request: "Make the app work offline; deliver build.bat", items: ["offline recipes"] })
  ok(/already saved/.test(r), "...and the same summary given again after a compaction is still recognised")
  await say("fresh-chat", "coordinator", "hello")
  ok(/3: STATUS.md says DONE only/.test(await sysFor("fresh-chat")), "the full request is in the memory block of a new chat")
}

console.log("Memory tool")
r = await M({ action: "save", kind: "decision", text: "Use plain HTML because the user wants no build step" })
ok(/decisions\.md/.test(r) && /plain HTML/.test(read(`${P}/decisions.md`)), "decisions are saved with the date")
await M({ action: "save", kind: "decision", text: "Use plain HTML because the user wants no build step" })
ok(read(`${P}/decisions.md`).split("plain HTML").length === 2, "the same decision is not saved twice")
await M({ action: "save", kind: "lesson", text: "Python 3.14 broke the date library", sure: false })
ok(/\(guess\)/.test(read(`${P}/lessons.md`)), "guesses are marked as guesses")
await M({ action: "save", kind: "status", text: "Search works; dark mode not started" })
ok(/## Current status\nSearch works/.test(read(`${P}/memory.md`)) && !/nothing done yet/.test(read(`${P}/memory.md`)), "status replaces the old status")
await M({ action: "save", kind: "me", text: "Prefers short answers" })
ok(/Prefers short answers/.test(read(`${HOME}/memory/about-me.md`)), "facts about the user go to about-me")
r = await M({ action: "save", kind: "fact", text: "api_key = sk-abcdefghijklmnopqrstu" })
ok(/Not saved/.test(r), "secrets are refused")
r = await M({ action: "forget", text: "Python 3.14" })
ok(/Forgot 1/.test(r) && !/Python 3.14/.test(read(`${P}/lessons.md`)), "forget removes matching memory lines")
r = await M({ action: "show" })
ok(/tokens/.test(r), "show reports memory size in tokens")

console.log("Helpers")
await say("kid", "builder", "Helper instruction ".repeat(60))
ok(!read(`${P}/current-request.md`).includes("Helper instruction"), "a helper's instructions never overwrite the saved request")
const hs = await sysFor("kid")
ok(/project-background/.test(hs) && !/I like tea/.test(hs), "helpers get short project background, not the user's whole memory")
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "checker", prompt: "check T1" } }, { output: "PASS - ran it" })
const reps = fs.existsSync(`${P}/reports`) ? fs.readdirSync(`${P}/reports`) : []
ok(reps.length === 1 && /PASS - ran it/.test(read(`${P}/reports/${reps[0]}`)), "every helper report is saved automatically")

await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "researcher", prompt: "look" } }, { output: "Background task started (task_id: abc, state: running)", metadata: { state: "running" } })
ok((fs.readdirSync(`${P}/reports`)).length === 1, "a 'background task started' placeholder is not saved as a report")

const long = "Line of a very long helper report. ".repeat(400) + "THE END"
const lo = { output: long }
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "builder", prompt: "build" } }, lo)
const newest = fs.readdirSync(`${P}/reports`).filter((f) => /builder/.test(f)).pop()
ok(lo.output.length < 4200 && /THE END/.test(lo.output) && /full report is saved/.test(lo.output), "a long helper report is shortened for the coordinator (start + end kept)")
ok(read(`${P}/reports/${newest}`).includes(long), "...and saved in full")

console.log("Checked before done")
await T({ action: "update", id: 3, status: "doing" })
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "builder", prompt: "print button" } }, { output: "Added the print button." })
r = await T({ action: "update", id: 3, status: "done", note: "page_check 0 errors" })
ok(/not marked done/.test(r), "in a bigger job, a builder's work can't be marked done before a checker has run")
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "checker", prompt: "check T3" } }, { output: "FAIL\nRan: ... the button does nothing" })
r = await T({ action: "update", id: 3, status: "done", note: "tried" })
ok(/not marked done/.test(r), "...nor after a checker FAIL")
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "checker", prompt: "check T3" } }, { output: "PASS\nRan: clicked print -> dialog opened" })
r = await T({ action: "update", id: 3, status: "done", note: "checker PASS" })
ok(/T3 is now done/.test(r), "...but it can after a checker PASS")
await T({ action: "add", items: ["Export the list to a file"] })
const t4 = JSON.parse(read(`${P}/tasks.json`)).items.find((i) => /Export the list/.test(i.text || i.title || ""))
await T({ action: "update", id: t4.id, status: "doing" })
const bo = { output: "Built the export button.\nUnfinished / uncertain:\n- empty lists export a broken file - noted in NOTES.md as by design." }
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "builder", prompt: "export" } }, bo)
ok(/warning words/.test(bo.output) && /empty lists export/.test(bo.output) && !/Unfinished \/ uncertain:"/.test(bo.output), "warning words in a builder report are quoted back to the coordinator (headings left out)")
const co = { output: "PASS\nExported a sample list; empty list gives a broken file (documented as by-design in NOTES.md)." }
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "checker", prompt: "check" } }, co)
ok(/does NOT count as a PASS/.test(co.output), "a checker PASS that excuses a problem as 'by design' is called out")
r = await T({ action: "update", id: t4.id, status: "done", note: "checker PASS" })
ok(/not marked done/.test(r), "...and does not let the task be marked done")
const clean = { output: "PASS\nRan: node test.mjs -> ALL PASSED; export opened in a text editor, 3 rows" }
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "checker", prompt: "check" } }, clean)
ok(!/warning words/.test(clean.output), "a clean report gets no warning")
// a builder that only writes a report file keeps the earlier checker PASS; one that changes code does not
await T({ action: "add", items: ["Write the summary file"] })
const t5 = JSON.parse(read(`${P}/tasks.json`)).items.find((i) => /summary file/.test(i.text || i.title || ""))
await T({ action: "update", id: t5.id, status: "doing" })
await h["tool.execute.after"]({ sessionID: "kidA", tool: "edit", args: { filePath: `${PROJ}/src/app.js` } }, { output: "ok" })
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "builder", prompt: "code" } }, { output: '<task id="kidA" state="completed">changed app.js</task>'.replace("kidA", "ses_kidA") })
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "checker", prompt: "check" } }, { output: "PASS\nRan: npm test -> 10 pass" })
await h["tool.execute.after"]({ sessionID: "ses_kidB", tool: "write", args: { filePath: `${PROJ}/RESULT.md` } }, { output: "ok" })
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "builder", prompt: "report" } }, { output: '<task id="ses_kidB" state="completed">wrote RESULT.md</task>' })
r = await T({ action: "update", id: t5.id, status: "done", note: "checker PASS" })
ok(/is now done/.test(r), "a builder that only wrote a report file does not undo the checker PASS")
await T({ action: "add", items: ["Second code change"] })
const t6 = JSON.parse(read(`${P}/tasks.json`)).items.find((i) => /Second code change/.test(i.text || i.title || ""))
await T({ action: "update", id: t6.id, status: "doing" })
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "checker", prompt: "check" } }, { output: "PASS\nRan: npm test" })
await h["tool.execute.after"]({ sessionID: "ses_kidC", tool: "write", args: { filePath: `${PROJ}/NOTES.md` } }, { output: "ok" })
await h["tool.execute.after"]({ sessionID: "ses_kidC", tool: "edit", args: { filePath: `${PROJ}/src/app.js` } }, { output: "ok" })
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "builder", prompt: "code" } }, { output: '<task id="ses_kidC" state="completed">changed code</task>' })
r = await T({ action: "update", id: t6.id, status: "done", note: "checker PASS" })
ok(/not marked done/.test(r), "...but a builder that changed code does")
const ne = { output: "Notes: No edit/write tools existed in this environment, so files were written via PowerShell here-strings." }
await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "builder", prompt: "x" } }, ne)
ok(/setup fault/.test(ne.output) && /Install or Repair/.test(ne.output), "a builder without an edit tool is flagged as a setup fault for the coordinator")

console.log("The user's mouse, keyboard and screen")
{
  const run = (command) => h["tool.execute.before"]({ tool: "bash", sessionID: "kid", callID: "c" }, { args: { command } }).then(() => "", (e) => String(e.message))
  fs.writeFileSync(PROJ + "/click.ps1", '[Mouse]::SetCursorPos(650, 261)\n[Mouse]::mouse_event(2, 0, 0, 0, 0)')
  fs.writeFileSync(PROJ + "/bot.py", "import pyautogui\npyautogui.click(10, 10)")
  fs.writeFileSync(PROJ + "/shot.ps1", "$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)")
  const refused = async (c) => /Refused.*mouse/.test(await run(c))
  ok(await refused("powershell -NoProfile -ExecutionPolicy Bypass -File click.ps1 2>&1 | Out-String"), "a test script that moves the real mouse is refused")
  ok(await refused(`& "${PROJ}/click.ps1"`) && await refused(".\\click.ps1") && await refused("python bot.py"), "...however the script is started")
  ok(await refused("[System.Windows.Forms.SendKeys]::SendWait('{ENTER}')") && await refused("$w = New-Object -ComObject WScript.Shell; $w.SendKeys('%{TAB}')") && await refused("DisplaySwitch.exe /internal"), "typing keys or switching screens from the command line is refused")
  for (const c of ["Get-Content click.ps1", "Select-String -Pattern SetCursorPos -Path click.ps1", "Remove-Item click.ps1", "powershell -File shot.ps1", "$el.SendKeys('abc')", "python -m pytest"])
    ok(await run(c) === "", `allowed: ${c}`)
}

console.log("Browsers only through page_check")
const before = (command) => h["tool.execute.before"]({ tool: "bash", sessionID: "kid", callID: "c" }, { args: { command } }).then(() => "", (e) => String(e.message))
ok(/Blocked/.test(await before('& "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --remote-debugging-port=9222 file:///x.html')), "starting headless Edge directly is blocked")
ok(/Blocked/.test(await before("Stop-Process -Name msedge -Force")), "closing all Edge windows by name is blocked")
ok(/Blocked/.test(await before("taskkill /F /IM chrome.exe")), "taskkill of all Chrome windows is blocked")
fs.writeFileSync(PROJ + "/cdp.mjs", 'spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", ["--remote-debugging-port=9222"])')
ok(/Blocked/.test(await before("node cdp.mjs")), "a hand-made script that starts a browser is blocked")
ok(await before("node --check app.js") === "", "a syntax check is allowed")
ok(await before('Select-String -Pattern "msedge" -Path notes.txt') === "", "searching text for the word msedge is allowed")
ok(await before(`node "${HOME}/system/tools/page-check.mjs" x.html`) === "", "the page checker itself is allowed")
ok(!!(h.tool && h.tool.page_check), "the page_check tool is available")
const browser = ["/opt/pw-browsers/chromium", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium", "/usr/bin/google-chrome"].find((b) => fs.existsSync(b))
if (browser) {
  fs.writeFileSync(PROJ + "/page.html", "<!doctype html><script>window.ready = true; console.error('oops'); setTimeout(() => missingFn(), 50)</script>")
  const pc = await h.tool.page_check.execute({ target: "page.html", wait: 1, checks: ["window.ready"] }, { sessionID: "s1" })
  ok(/uncaught errors: 1/.test(pc) && /missingFn/.test(pc) && /oops/.test(pc) && /window.ready => true/.test(pc) && /browser: closed/.test(pc), "page_check reports page errors and its checks, and closes the browser")
  const slow = await h.tool.page_check.execute({ target: "page.html", wait: 1, checks: ["'z'.repeat(1500)", "'y'.repeat(9000)"] }, { sessionID: "s1" })
  ok(slow.includes("z".repeat(1500)) && /cut: 9000 characters in all/.test(slow), "page_check gives long answers in full and says when one was cut")
  let part = ""
  try { part = execFileSync(process.execPath, [HOME + "/system/tools/page-check.mjs", path.join(PROJ, "page.html"), "--wait", "0", "--timeout", "8", "--eval", "1+1", "--eval", "new Promise(() => {})", "--shot", path.join(PROJ, "limit.png")], { encoding: "utf8" }) } catch (e) { part = String(e.stdout || "") }
  ok(/=> 2/.test(part) && /NOT FINISHED at the time limit \(check 2 of 2/.test(part) && fs.existsSync(path.join(PROJ, "limit.png")), "at the time limit page_check keeps the answers so far, names the check that hung and still takes the picture")
} else console.log("  SKIP  page_check run (no Edge/Chrome on this computer)")

console.log("Journal and nudges")
await say("s1", "coordinator", "add a title")
await h["tool.execute.after"]({ sessionID: "s1", tool: "write", args: { filePath: PROJ + "/index.html" } }, { output: "ok" })
await reply("s1", "Added the title and checked it.")
await idle("s1")
const journal = read(`${P}/journal.md`)
ok(/Asked: add a title/.test(journal) && /Files changed:.*index\.html/.test(journal), "journal records the request and changed files")

await say("s1", "coordinator", "add a footer")
await reply("s1", "Let me look at the files now.")
await idle("s1")
ok(ctx.nudges.length === 1 && /Carry on/.test(ctx.nudges[0]), "a reply that only announces a step gets a 'carry on' nudge")
await say("s1", "coordinator", "actually, make it blue")                 // the user types while a nudge is pending
await reply("s1", "Done.")
await idle("s1")
ok(/Asked: actually, make it blue/.test(read(`${P}/journal.md`)), "a message typed while a nudge is pending is not swallowed")
await say("s1", "coordinator", ctx.nudges[0])                             // the nudge text itself arriving late is harmless
await say("s1", "coordinator", "check the code for bugs")
await reply("s1", "Let me look at the files now.")
await idle("s1")
ok(ctx.nudges.length === 1, "no nudge when the user only asked for a check or report")
await say("s1", "coordinator", "Review this project for bugs. Report only, do not change anything.")
await reply("s1", "Found 2 problems. Say the word and I'll fix #1 and #2 first.")
await idle("s1")
ok(ctx.nudges.length === 1, "no nudge after a report-only request, even when the answer offers to fix things")
await say("s1", "coordinator", "add a footer")
await reply("s1", "Found it. Want me to go ahead and I'll start now?")
await idle("s1")
ok(ctx.nudges.length === 1, "no nudge when the AI offers something and waits for a yes")
await say("s1", "coordinator", "add a footer")
await reply("s1", "Which colour do you want?")
await idle("s1")
ok(ctx.nudges.length === 1, "no nudge after the AI asked the user a question")

console.log("Compaction")
await say("s1", "coordinator", "do more work")
for (let i = 0; i < 3; i++) await h["tool.execute.after"]({ sessionID: "s1", tool: "read", args: {} }, { output: "x" })
const comp = { context: [] }
await h["experimental.session.compacting"]({ sessionID: "s1" }, comp)
ok(/## Goal/.test(comp.prompt || "") && /words/.test(comp.prompt || ""), "compaction uses our short summary format instead of Kilo's long one")
await reply("s1", "## Goal\nBuild the recipe app and then some more so that it is long enough to count as a real summary.")
await h.event({ event: { type: "session.compacted", properties: { sessionID: "s1" } } })
ok(/Build the recipe app/.test(read(`${P}/handoff.md`)), "the compaction summary is saved automatically")

{
  const a = { options: { reasoningEffort: "high", top_k: 64 }, maxOutputTokens: 16384 }, b = structuredClone(a)
  await h["chat.params"]({ sessionID: "s1", agent: "compaction" }, a); await h["chat.params"]({ sessionID: "s1", agent: "coordinator" }, b)
  ok(a.options.reasoningEffort === "low" && a.options.top_k === 64 && a.maxOutputTokens === 6000, "a summary gets little thinking and a small answer space")
  ok(b.options.reasoningEffort === "high" && b.maxOutputTokens === 16384, "...normal work keeps the user's settings")
  const lines = () => (read(`${HOME}/system/plugin-log.txt`).match(/ran out of output while thinking/g) || []).length, n = lines()
  await h.event({ event: { type: "message.updated", properties: { info: { id: "sx", sessionID: "s1", role: "assistant", summary: true, finish: "length", time: { completed: 1 } } } } })
  ok(lines() === n, "a summary that ran out of space is not taken for the work running out")
}

console.log("Keeping requests small")
const mk = (i) => ({ info: { role: "assistant" }, parts: [{ type: "tool", state: { status: "completed", input: { f: i }, output: "y".repeat(11000) + "ERROR at the end" } }] })
const msgs = [{ info: { role: "user" }, parts: [{ type: "text", text: "audit" }] }]
for (let i = 0; i < 20; i++) msgs.push(mk(i))
await h["experimental.chat.messages.transform"]({ sessionID: "s1" }, { messages: msgs })
const chars = msgs.reduce((n, m) => n + m.parts.reduce((k, p) => k + (p.text || (p.state && p.state.output) || "").length, 0), 0)
ok(chars / 3.2 < 65536 - 16384 - 7000, `20 big file reads are shrunk to fit the window (about ${Math.round(chars / 3.2)} tokens)`)
ok(/ERROR at the end/.test(msgs[1].parts[0].state.output), "shortened results keep their ending (errors, test results)")
ok(msgs[msgs.length - 1].parts[0].state.output.length > 11000, "the newest result is kept whole")
// Kilo summarises at the window minus the output limit: requests use the room up to a little under that, never more
for (const [w, most] of [[32768, 24576], [65536, 49152], [98304, 81920], [262144, 222822]]) {
  const file = `${HOME}/settings/model-context.txt`, old = read(file)
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, String(w))
  const m = [{ info: { id: "u", role: "user" }, parts: [{ type: "text", text: "go" }] }], sid = "room" + w
  let top = 0, low = 1e9
  for (let i = 1; i <= 160; i++) {
    m.push({ info: { id: "g" + i, role: "assistant" }, parts: [{ type: "tool", tool: "bash", state: { status: "completed", input: {}, output: "z".repeat(5000) } }] })
    const r = structuredClone(m); await h["experimental.chat.messages.transform"]({ sessionID: sid }, { messages: r })
    const t = r.reduce((n, x) => n + x.parts.reduce((k, p) => k + (p.text || p.state.output).length, 0), 0) / 3.2
    if (top && t < top) low = Math.min(low, t); top = Math.max(top, t)
  }
  fs.writeFileSync(file, old)
  ok(top < most && (w < 98304 || (top > w * 0.5 && low >= 12000)), `a ${Math.round(w / 1024)}k model uses its room without reaching the summary point (${Math.round(top)} of ${most} tokens, never cut below ${Math.round(low)})`)
}
// a shortened reading says which lines are missing, and only shows whole lines
{
  const L = Array.from({ length: 300 }, (_, i) => `${i + 1}: line number ${i + 1} of the file, with some words in it`)
  const file = "<path>a.txt</path>\n<type>file</type>\n<content>\n" + L.join("\n") + "\n\n(End of file - total 300 lines)\n</content>"
  const rd = (i) => ({ info: { id: "r" + i, role: "assistant" }, parts: [{ type: "tool", tool: "read", state: { status: "completed", input: { filePath: "a.txt" }, output: file } }] })
  const run = async (n, sid) => { const m = [{ info: { id: "u", role: "user" }, parts: [{ type: "text", text: "look" }] }]; for (let i = 0; i < n; i++) m.push(rd(i)); await h["experimental.chat.messages.transform"]({ sessionID: sid }, { messages: m }); return m.slice(1).map((x) => x.parts[0].state.output) }
  for (const [n, sid] of [[14, "rd1"], [120, "rd2"]]) {
    const out = (await run(n, sid)), cut = out.filter((o) => o !== file)
    const honest = cut.every((o) => {
      const [, a, b] = o.match(/lines (\d+) to (\d+) are NOT shown/) || []
      const shown = o.split("\n").filter((l) => /^\d+: /.test(l))
      return a && shown.every((l) => L.includes(l)) && shown.length + (b - a + 1) === 300 && !shown.includes(L[a - 1]) && !shown.includes(L[b - 1])
    })
    ok(cut.length > 0 && honest, `a shortened file reading names exactly the missing lines and breaks off no line (${cut.length} of ${n}, shortest ${Math.min(...cut.map((o) => o.length))} characters)`)
    ok(out[n - 1] === file, "...the newest reading stays whole")
  }
  const ed = (error) => [{ info: { id: "e", role: "assistant" }, parts: [{ type: "tool", tool: "edit", state: { status: "error", input: {}, error } }] }]
  const miss = ed("Could not find oldString in the file. It must match exactly."), other = ed("File not found")
  await h["experimental.chat.messages.transform"]({ sessionID: "ed1" }, { messages: miss }); await h["experimental.chat.messages.transform"]({ sessionID: "ed1" }, { messages: miss })
  await h["experimental.chat.messages.transform"]({ sessionID: "ed2" }, { messages: other })
  ok(miss[0].parts[0].state.error.split("[Memory System:").length === 2 && /read just those lines again/.test(miss[0].parts[0].state.error), "an edit that missed says to read those lines again (once)")
  ok(!/Memory System/.test(other[0].parts[0].state.error), "...other edit errors stay as they are")
}
// thinking from older steps is dropped first, the newest steps keep theirs, and the cut stays put
const step = (i) => ({ info: { id: "m" + i, role: "assistant" }, parts: [{ type: "reasoning", text: "t".repeat(9000) }, { type: "tool", state: { status: "completed", input: { f: i }, output: "small result " + i } }] })
const small = [{ info: { id: "u", role: "user" }, parts: [{ type: "text", text: "build it" }] }, step(1), step(2)]
await h["experimental.chat.messages.transform"]({ sessionID: "th" }, { messages: small })
ok(small[1].parts.some((p) => p.type === "reasoning"), "a small chat keeps all its thinking")
const big = () => { const m = [{ info: { id: "u", role: "user" }, parts: [{ type: "text", text: "build it" }] }]; for (let i = 1; i <= 14; i++) m.push(step(i)); return m }
const b1 = big()
await h["experimental.chat.messages.transform"]({ sessionID: "th2" }, { messages: b1 })
const thinkLeft = (m) => m.filter((x) => (x.parts || []).some((p) => p.type === "reasoning")).length
ok(thinkLeft(b1) < 14 && b1[13].parts[0].type === "reasoning" && b1[14].parts[0].type === "reasoning", `a big chat drops older thinking first (kept ${thinkLeft(b1)} of 14), newest steps keep theirs`)
ok(b1.every((m) => m.parts.some((p) => p.type === "tool" ? /small result/.test(p.state.output) : true)), "...and keeps every tool result whole when that is enough")
const b2 = big(); b2.push(step(15))
await h["experimental.chat.messages.transform"]({ sessionID: "th2" }, { messages: b2 })
const firstKept = (m) => m.findIndex((x) => x.info.role === "assistant" && x.parts.some((p) => p.type === "reasoning"))
ok(firstKept(b2) >= firstKept(b1), "the next request keeps the same start (the cut never moves back), so the prompt cache stays valid")
// a growing chat (like a builder's): each request must start with exactly what the previous one sent,
// except on the few requests where a cut moves (prompt cache stays valid)
{
  const full = [{ info: { id: "u", role: "user" }, parts: [{ type: "text", text: "build it" }] }]
  // like the real Kilo: the hook gets an EMPTY input, the chat id is only in the messages, and each answer
  // carries the size the model server measured (here: 9,000 tokens of system prompt and tools, 2.5 characters per token)
  full[0].info.sessionID = "grow"
  const gstep = (i) => ({ info: { id: "g" + i, sessionID: "grow", role: "assistant", time: { completed: 1 } }, parts: [{ type: "reasoning", text: "t".repeat(2500) }, { type: "tool", state: { status: "completed", input: { f: i }, output: "r".repeat(6000) + " end " + i } }] })
  for (let i = 1; i <= 60; i++) full.push(gstep(i))
  const ser = (m) => JSON.stringify(m.map((x) => x.parts))
  let prev = "", breaks = 0, maxChars = 0, sent = 0, reread = 0
  for (let n = 2; n <= full.length; n++) {
    const req = JSON.parse(JSON.stringify(full.slice(0, n)))
    await h["experimental.chat.messages.transform"]({}, { messages: req })
    const s2 = ser(req).slice(0, -2)                     // compare everything but the closing brackets
    if (prev && !s2.startsWith(prev)) { breaks++; let i = 0; while (prev[i] === s2[i]) i++; reread += s2.length - i } else reread += s2.length - prev.length
    sent += s2.length
    prev = s2; maxChars = Math.max(maxChars, s2.length)
    if (full[n]) full[n].info.tokens = { input: Math.round(9000 + s2.length / 2.5), output: 50, cache: { read: 0, write: 0 } }
  }
  ok(9000 + maxChars / 2.5 < 65536 * 0.7, `a growing chat of code (2.5 characters per token) stays under the compaction point (max about ${Math.round(9000 + maxChars / 2.5)} tokens)`)
  ok(breaks > 0 && breaks <= 20, `the start of the chat changes only when a cut moves (${breaks} of 60 requests)`)
  ok(reread / sent < 0.3, `the model server can reuse its cache for most of each request (${Math.round(100 * reread / sent)}% read again)`)
}
// old screenshots count as part of the chat and go when it gets too big; the newest and the user's own stay
{
  const shot = () => ({ type: "file", mime: "image/png", url: "data:image/png;base64,AAAA" })
  const look = (i) => ({ info: { id: "p" + i, role: "assistant" }, parts: [{ type: "tool", tool: "read", state: { status: "completed", input: { f: i }, output: "Image read", attachments: [shot()] } }] })
  const few = [{ info: { id: "u", role: "user" }, parts: [{ type: "text", text: "look" }, shot()] }]
  for (let i = 1; i <= 10; i++) few.push(look(i))
  await h["experimental.chat.messages.transform"]({ sessionID: "pic1" }, { messages: few })
  ok(few.slice(1).every((m) => m.parts[0].state.attachments.length === 1), "a few screenshots stay in the chat")
  const many = [{ info: { id: "u", role: "user" }, parts: [{ type: "text", text: "look" }, shot()] }]
  for (let i = 1; i <= 60; i++) many.push(look(i))
  await h["experimental.chat.messages.transform"]({ sessionID: "pic2" }, { messages: many })
  const left = many.slice(1).filter((m) => m.parts[0].state.attachments.length).length
  ok(left < 40 && many[60].parts[0].state.attachments.length === 1, `old screenshots are removed from a full chat, the newest stay (${left} of 60 left)`)
  ok(many[0].parts.length === 2 && /older picture removed/.test(many[1].parts[0].state.output), "the user's own picture stays, and a removed one says so")
}
const o = { output: "z".repeat(50000) }
await h["tool.execute.after"]({ sessionID: "s1", tool: "read", args: {} }, o)
ok(o.output.length < 16500, "a single huge tool result is cut")
const o2 = { output: "x".repeat(40000) + "# tests 12 pass 12" }
await h["tool.execute.after"]({ sessionID: "s1", tool: "bash", args: {} }, o2)
ok(/tests 12 pass 12$/.test(o2.output), "...keeping its end (test summaries, errors)")

console.log("GitHub backup (fake GitHub, memory folder only)")
await M({ action: "save", kind: "fact", text: "trigger a backup" })
await wait(4000)
const repos = fs.existsSync(BARE + "/tester") ? fs.readdirSync(BARE + "/tester") : []
ok(repos.includes("kilo-memory-backup.git"), "the memory folder gets one private repo")
ok(!repos.includes("my-app.git") && !fs.existsSync(PROJ + "/.git"), "project folders are never turned into repos or uploaded")
const ls = (r) => { try { return execFileSync("git", ["--git-dir", `${BARE}/tester/${r}`, "ls-tree", "-r", "--name-only", "HEAD"]).toString() } catch { return "" } }
ok(/about-me\.md/.test(ls("kilo-memory-backup.git")), "the memory backup contains about-me.md")
fs.writeFileSync(`${P}/memory.md`, read(`${P}/memory.md`) + "\n- token: ghp_abcdefghijklmnopqrstuvwxyz123456\n")
await M({ action: "save", kind: "fact", text: "another change" })
await wait(3000)
ok(/backup paused/.test(read(`${HOME}/system/plugin-log.txt`)), "nothing is uploaded when a memory file contains something that looks like a key")

console.log("Builder that changes nothing")
sessions.bk = { parentID: "s1" }; sessions.bk2 = { parentID: "s1" }
await say("bk", "builder", "build the harness")
let nudged = []
for (let i = 1; i <= 30; i++) { const o = { output: "file list" }; await h["tool.execute.after"]({ sessionID: "bk", tool: i % 2 ? "bash" : "read", args: { command: "dir" } }, o); if (/no file changed/.test(o.output)) nudged.push(i) }
ok(nudged.join(",") === "12,18,28", "a builder that only reads is reminded at 12, told reading stops at 18, and reminded at 28 (got " + nudged.join(",") + ")")
const tryCall = async (id, tool, args) => { try { await h["tool.execute.before"]({ sessionID: id, tool }, { args }); return "ran" } catch (e) { return /Refused by the Memory System/.test(e.message) ? "refused" : "other" } }
ok(await tryCall("bk", "read", { filePath: "x" }) === "refused", "after 18 calls with no change, the builder's read is refused")
ok(await tryCall("bk", "bash", { command: 'Get-Content "a.h" -TotalCount 40' }) === "refused", "...and so is a shell command that only reads files")
ok(await tryCall("bk", "bash", { command: '$m="C:\\x"; Select-String -Path "$m\\a.h" -Pattern y' }) === "refused", "...also with a variable in front")
ok(await tryCall("bk", "bash", { command: "cmd /c build_dlls.bat" }) === "ran", "...but running the build is allowed")
ok(await tryCall("bk", "write", { filePath: PROJ + "/b.bat", content: "x" }) === "ran", "...and writing a file is allowed")
sessions.bk3 = { parentID: "s1" }; await say("bk3", "builder", "make the harness faster")
nudged = []
for (let i = 1; i <= 30; i++) { const o = { output: "x" }; await h["tool.execute.after"]({ sessionID: "bk3", tool: "bash", args: { command: i % 10 ? "dir" : "cmd /c build.bat" } }, o); if (/no file changed/.test(o.output)) nudged.push(i) }
ok(!nudged.length, "a builder that keeps building is working: no reminder")
await h["tool.execute.after"]({ sessionID: "bk", tool: "write", args: { filePath: PROJ + "/b.bat" } }, { output: "ok" })
ok(await tryCall("bk", "read", { filePath: "x" }) === "ran", "once a file is changed, reading works again")
ok(await tryCall("bk2", "read", { filePath: "x" }) === "ran", "a builder that changed a file early is never refused")
await say("bk2", "builder", "build it")
await h["tool.execute.after"]({ sessionID: "bk2", tool: "write", args: { filePath: PROJ + "/a.js" } }, { output: "ok" })
nudged = []
for (let i = 2; i <= 30; i++) { const o = { output: "x" }; await h["tool.execute.after"]({ sessionID: "bk2", tool: "bash", args: { command: "dir" } }, o); if (/no file changed/.test(o.output)) nudged.push(i) }
ok(!nudged.length, "a builder that has changed a file is not reminded")

nudged = []
for (let i = 1; i <= 50; i++) { const o = { output: "x" }; await h["tool.execute.after"]({ sessionID: "bk2", tool: "read", args: { filePath: "y" } }, o); if (/look-ups in a row/.test(o.output)) nudged.push(o.output) }
ok(nudged.length >= 2 && /a\.js/.test(nudged[0]), "a builder that changed something and then only looks around is reminded, with the files it changed")

console.log("Bug hunts are not refused look-ups")
{
  sessions.bh = { parentID: "s1" }
  await say("bh", "builder", "TASK T2: the program stops right after it starts. Find the cause of the crash and fix it.")
  const said = []
  for (let i = 1; i <= 26; i++) { const o = { output: "x" }; await h["tool.execute.after"]({ sessionID: "bh", tool: "read", args: { filePath: "y" } }, o); if (/Memory System/.test(o.output)) said.push([i, o.output]) }
  ok(await tryCall("bh", "read", { filePath: "x" }) === "ran", "a builder that must find a cause is never refused a look-up")
  ok(said.length === 1 && said[0][0] === 25 && /ruled out/.test(said[0][1]), "...it is only asked to write down what is certain and what is ruled out")
}

console.log("A helper that is stopped halfway")
{
  const list = () => fs.readdirSync(P + "/reports").filter((f) => f.endsWith("-unfinished.md"))
  const abort = (id) => h.event({ event: { type: "message.updated", properties: { info: { id: "m9", sessionID: id, role: "assistant", error: { name: "MessageAbortedError", data: {} } } } } })
  const brief = "TASK T3: find out why the export is empty and fix it."
  sessions.ses_stop = { parentID: "s1" }
  await say("ses_stop", "builder", brief)
  const n0 = list().length
  await reply("ses_stop", "The cache theory is ruled out: the export is empty with the cache switched off as well.")
  await reply("ses_stop", "Cause: writer.js:40 closes the file before the rows are written. Fix: wait for the rows first.")
  await h["tool.execute.after"]({ sessionID: "ses_stop", tool: "bash", args: { command: "npm test" } }, { output: "1 failed", metadata: { exit: 1 } })
  await h["tool.execute.after"]({ sessionID: "ses_stop", tool: "edit", args: { filePath: PROJ + "/src/writer.js" } }, { output: "ok" })
  ok(list().length === n0 + 1, "a helper's findings are on disk while it works (also survives closing Kilo)")
  sessions.main2 = {}
  await say("main2", "coordinator", "go on")
  ok(!/stopped before they could report/.test(await sysFor("main2")), "a helper that is still working is not listed as stopped")
  await abort("ses_stop")
  const f = list().map((x) => read(P + "/reports/" + x)).find((x) => x.includes(brief)) || ""
  ok(f.includes(brief) && /cache theory is ruled out/.test(f) && /writer\.js:40/.test(f) && /src\/writer\.js/.test(f) && /npm test` -> exit 1/.test(f), "the kept report has the brief, the findings, what was ruled out, the files and the commands")
  sessions.main3 = {}
  await say("main3", "coordinator", "resume")
  const block = await sysFor("main3")
  ok(/stopped before they could report/.test(block) && /writer\.js:40/.test(block), "the next main chat is told about it, with its last words")
  const msgs = () => [{ info: { id: "a1", role: "assistant", sessionID: "main3" }, parts: [{ type: "tool", tool: "task", callID: "c1", state: { status: "error", error: "Tool execution aborted", input: { prompt: brief } } }] }]
  const m1 = msgs(), m2 = msgs()
  await h["experimental.chat.messages.transform"]({}, { messages: m1 }); await h["experimental.chat.messages.transform"]({}, { messages: m2 })
  ok(/unfinished\.md/.test(m1[0].parts[0].state.error) && m1[0].parts[0].state.error === m2[0].parts[0].state.error, "the stopped call itself points to the file, the same way in every request")
  sessions.ses_fine = { parentID: "s1" }
  await say("ses_fine", "builder", "TASK T4: rename the button."); await reply("ses_fine", "The button is renamed in ui.js:12 and the page still loads as before.")
  const n1 = list().length
  await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "builder", prompt: "TASK T4: rename the button." } }, { output: '<task id="ses_fine" state="completed">Done: renamed.</task>' })
  ok(list().length === n1 - 1 && list().length === n0 + 1, "a helper that reports normally leaves only its real report")
}

console.log("Commands that need more time")
{
  const time = async (args) => { await h["tool.execute.before"]({ sessionID: "bh", tool: "bash" }, { args }); return args.timeout }
  ok(await time({ command: 'cmd /c "build_all.bat > b.log 2>&1"' }) === 1800000 && await time({ command: "npm ci" }) === 1800000 && await time({ command: "cargo build --release" }) === 1800000, "builds and installs get 30 minutes when no limit was given")
  ok(await time({ command: "git status" }) === undefined && await time({ command: "dist\\start.bat" }) === undefined && await time({ command: "npm run dev" }) === undefined, "other commands, programs and servers keep Kilo's limit")
  ok(await time({ command: "npm test", timeout: 5000 }) === 5000, "a limit the model chose itself is kept")
  const o = { output: "x\n<shell_metadata>\nshell tool terminated command after exceeding timeout 600000 ms.\n</shell_metadata>" }
  await h["tool.execute.after"]({ sessionID: "bh", tool: "bash", args: { command: "python make_data.py > a.log", timeout: 600000 } }, o)
  ok(/did not fail, it was stopped by the time limit \(600 s\)/.test(o.output), "a command stopped by the limit is explained")
  ok(await time({ command: "python make_data.py > b.log", timeout: 600000 }) === 1800000, "...and gets three times as long when it is run again")
}

console.log("A chat where shortening no longer helps")
{
  const run = async (sid, compactAt) => {
    sessions[sid] = { parentID: "s1" }
    await say(sid, "builder", "build it")
    const all = [{ info: { id: "u", role: "user", sessionID: sid }, parts: [{ type: "text", text: "build it" }] }]
    let moves = 0, before = "", biggest = 0
    for (let i = 0; i < 40; i++) {
      const sent = structuredClone(all)
      await h["experimental.chat.messages.transform"]({}, { messages: sent })
      const now = JSON.stringify(sent)
      if (before && !now.startsWith(before.slice(0, Math.floor(before.length * 0.5)))) moves++
      before = now; biggest = Math.max(biggest, now.length)
      // long calls and texts: the part that can't be shortened
      all.push({ info: { id: sid + i, role: "assistant", sessionID: sid }, parts: [{ type: "text", text: "t".repeat(900) }, { type: "tool", tool: "bash", state: { status: "completed", input: { command: "c".repeat(1800) }, output: "o".repeat(5000) } }] })
    }
    return { moves, biggest }
  }
  const r1 = await run("hold1")
  const plog = read(`${HOME}/system/plugin-log.txt`)
  ok(/letting this chat be summarised once/.test(plog), "when the cuts come one after another, the chat is left to be summarised instead")
  ok(r1.biggest < 65536 * 0.9 * 3.2, "...and a request still never outgrows the model's window if no summary comes (" + r1.biggest + " characters)")
}

console.log("A helper's chat is summarised")
{
  sessions.ses_sum = { parentID: "s1" }
  const brief = "TASK T9: port the parser. DONE MEANS: npm test passes.\nALREADY DECIDED: keep the old names."
  await say("ses_sum", "builder", brief)
  await h["tool.execute.after"]({ sessionID: "ses_sum", tool: "edit", args: { filePath: PROJ + "/src/parser.js" } }, { output: "ok" })
  await h["tool.execute.after"]({ sessionID: "ses_sum", tool: "bash", args: { command: "npm test" } }, { output: "2 failed", metadata: { exit: 1 } })
  await h["tool.execute.after"]({ sessionID: "ses_sum", tool: "edit", args: { filePath: PROJ + "/src/lexer.js" } }, { output: "ok" })
  const c1 = { context: [] }
  await h["experimental.session.compacting"]({ sessionID: "ses_sum" }, c1)
  ok(/## Findings/.test(c1.prompt || ""), "a helper gets its own summary format (findings and exact places are kept)")
  await h.event({ event: { type: "session.compacted", properties: { sessionID: "ses_sum" } } })
  await h["chat.message"]({ sessionID: "ses_sum", agent: "builder" }, { parts: [{ type: "text", text: "Continue if you have next steps", synthetic: true }] })
  const after = await sysFor("ses_sum")
  ok(after.includes(brief), "...its brief comes back word for word")
  ok(/src\/parser\.js/.test(after) && /src\/lexer\.js/.test(after) && /npm test/.test(after), "...with the files it changed and the commands it ran")
  const out = { output: '<task id="ses_sum" state="completed"><task_result>No files were changed this session.</task_result></task>' }
  await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "builder", prompt: "x" } }, out)
  ok(/recorded while this builder worked/.test(out.output) && /src\/lexer\.js/.test(out.output) && /exit 1/.test(out.output), "the coordinator sees what the builder really changed and ran, whatever its report says")
  ok(/untested/.test(out.output), "...and that the last change was never run")
  await reply("ses_sum", "Now fixing the lexer.")
  const none = { output: '<task id="ses_sum" state="completed">\n<task_result>\n\n</task_result>\n</task>' }
  await h["tool.execute.after"]({ sessionID: "s1", tool: "task", args: { subagent_type: "builder", prompt: "x" } }, none)
  ok(/WITHOUT a report/.test(none.output) && /Now fixing the lexer/.test(none.output), "an empty report is explained, with the helper's last words")
  await h["experimental.session.compacting"]({ sessionID: "s1" }, { context: [] })
  await say("s1", "coordinator", "go on")
  ok(/YOUR PERMANENT MEMORY/.test(await sysFor("s1")), "a summary that never finished does not switch the memory off")
}

console.log("Tasks sent as JSON, automatic project memory")
{
  await T({ action: "add", items: ['{"text": "Goal 9: sound works", "status": "todo"}', "Goal 9: sound works"] })
  const j = JSON.parse(read(`${P}/tasks.json`)).items.filter((i) => /sound works/.test(i.text))
  ok(j.length === 1 && j[0].text === "Goal 9: sound works", "a task sent as JSON is stored as its words, once")
  const PROJ2 = path.join(tmp, "proj", "second"); fs.mkdirSync(PROJ2, { recursive: true })
  const h2 = await plugin.server({ ...ctx, directory: PROJ2 }), P2 = `${HOME}/memory/projects/second`
  const T2 = (a) => h2.tool.tasks.execute(a, { sessionID: "z" })
  await T2({ action: "start", request: "Make a clock", items: ["show the time"] })
  await T2({ action: "update", id: 1, status: "doing" }); await T2({ action: "update", id: 1, status: "done", note: "ran it" })
  ok(/## Goal\nMake a clock/.test(read(`${P2}/memory.md`)) && /1 task\(s\) done, 0 open/.test(read(`${P2}/memory.md`)), "goal and status of a project fill themselves in from the task list")
  await h2.tool.memory.execute({ action: "save", kind: "status", text: "Clock runs, alarm missing" }, { sessionID: "z" })
  await T2({ action: "add", items: ["alarm"] })
  for (let i = 0; i < 4; i++) { await T2({ action: "update", id: 2, status: "doing" }); if (i < 3) await T2({ action: "update", id: 2, status: "todo", note: "no sound device" }) }
  ok(/Clock runs, alarm missing/.test(read(`${P2}/memory.md`)), "...but never replace a status the AI saved")
  ok(/"alarm" failed 3 times.*no sound device/.test(read(`${P2}/lessons.md`)), "a blocked task is remembered as a lesson")
}

console.log("Cut-off writes")
const cut = [{ info: { role: "assistant" }, parts: [{ type: "tool", tool: "write", state: { status: "error", error: "Invalid input for tool write: JSON parsing failed: Text: {\"filePath\":\"a.bat\",\"content\":\"@echo off" } }] }, { info: { role: "user" }, parts: [{ type: "text", text: "go on" }] }]
await h["experimental.chat.messages.transform"]({ sessionID: "bk" }, { messages: cut })
ok(/Redo it now in smaller pieces/.test(cut[0].parts[0].state.error), "a cut-off write gets a hint to redo it in pieces")
await h["experimental.chat.messages.transform"]({ sessionID: "bk" }, { messages: cut })
ok((cut[0].parts[0].state.error.match(/Memory System/g) || []).length === 1, "the hint is added only once")

console.log("Helper output size")
const longFile = Array.from({ length: 900 }, (_, i) => `${i + 1}: line number ${i + 1} of a long file with some text`).join("\n")
let ro = { output: longFile }
await h["tool.execute.after"]({ sessionID: "bk", tool: "read", args: { filePath: "big.cpp" } }, ro)
ok(ro.output.length < 10400 && /read on from line \d+/.test(ro.output) && ro.output.startsWith("1: line"), "a helper's long file read is cut at the end with the line to read on from")
let bo2 = { output: "x".repeat(30000) + "\nerror C2065: tail" }
await h["tool.execute.after"]({ sessionID: "bk", tool: "bash", args: { command: "cmd /c build.bat" } }, bo2)
ok(bo2.output.length < 10400 && /error C2065: tail$/.test(bo2.output), "a helper's long command output keeps its end (errors) within 10,000 characters")
let mo = { output: "y".repeat(14000) }
await h["tool.execute.after"]({ sessionID: "s1", tool: "bash", args: { command: "dir" } }, mo)
ok(mo.output.length === 14000, "the main chat keeps the larger limit")

console.log("Can't be done needs a real try")
{
  const PT = path.join(tmp, "proj", "try-app"); fs.mkdirSync(PT, { recursive: true })
  sessions.c1 = {}; sessions.ses_try = { parentID: "c1" }
  const x = await plugin.server({ ...ctx, directory: PT })
  const X = `${HOME}/memory/projects/try-app`
  const said = (id, agent, text) => x["chat.message"]({ sessionID: id, agent }, { parts: [{ type: "text", text }] })
  const tasks = (a) => x.tool.tasks.execute(a, { sessionID: "c1" })
  const list = () => JSON.parse(read(`${X}/tasks.json`))
  const send = async (subagent_type, prompt) => { const o = { args: { subagent_type, prompt } }; try { await x["tool.execute.before"]({ sessionID: "c1", tool: "task" }, o); return { prompt: o.args.prompt } } catch (e) { return { refused: String(e.message) } } }
  const back = async (subagent_type, prompt, output) => { const o = { output }; await x["tool.execute.after"]({ sessionID: "c1", tool: "task", args: { subagent_type, prompt } }, o); return o.output }
  const REQ = "Port the invoice program in old-src so it runs here. If the old compiler can't be installed, replace it. Rules: never change old-src. Goals: it opens, it saves, it prints."
  await said("c1", "coordinator", REQ)
  await tasks({ action: "start", request: REQ, items: ["it opens", "it saves", "it prints"] })
  const giveUp = "GOAL: a new remake in another language (the old source cannot build on modern tools; you may rewrite)."
  let r = await send("builder", giveUp)
  ok(/never|nobody has tried/.test(r.refused || "") && /TRIED:/.test(r.refused), "a brief that replaces something because it 'cannot build' is refused when nobody tried")
  r = await send("builder", giveUp + "\nTRIED: `msbuild old.sln` -> error C1083")
  ok(!!r.refused, "...also with a TRIED line for a command no helper ever ran")
  r = await send("builder", giveUp)
  ok(!r.refused && /was never tried\. Try it for real first/.test(r.prompt), "...and after two refusals the helper is told to try first (no endless loop)")
  await said("ses_try", "builder", "try the build")
  await x["tool.execute.after"]({ sessionID: "ses_try", tool: "bash", args: { command: "msbuild old.sln /m" } }, { output: "error C1083", metadata: { exit: 1 } })
  r = await send("builder", giveUp + "\nTRIED: `msbuild old.sln` -> error C1083")
  ok(r.prompt === giveUp + "\nTRIED: `msbuild old.sln` -> error C1083", "a brief with a try a helper really made goes out unchanged")
  for (const fine of ["Fix it: the app won't start after saving. Edge case: empty list.", "If the old compiler can't be installed, replace it.", "Try the build first; if it can't be built, report the errors instead.",
    "The project won't build: error in main.c line 3. Fix the cause.", "We chose a new program because the user allows it."])
    ok((await send("builder", fine)).prompt === fine, `left alone: "${fine.slice(0, 60)}"`)

  console.log("The checker gets the user's words and answers for each task")
  await said("c1", "coordinator", "skip printing on paper, I'll test that myself")
  for (const id of [1, 2, 3]) await tasks({ action: "update", id, status: "doing" })
  await back("builder", "build", "Built all three.")
  const brief = (await send("checker", "Check it. FAIL only if it does not open.")).prompt
  ok(brief.includes(REQ) && /skip printing on paper/.test(brief), "a checker's brief carries the user's request word for word, and what they said later")
  ok(/- T1 it opens/.test(brief) && /- T3 it prints/.test(brief) && /LIKE THE USER:/.test(brief), "...and asks for one line per task and one real use")
  ok(!(await send("builder", "Build the next part.")).prompt.includes(REQ), "a builder's brief stays short")
  let o = await back("checker", brief, "PASS\nRan: app --selftest -> all passed")
  ok(/T1, T2, T3/.test(o) && /LIKE THE USER/.test(o) && !list().items.some((i) => i.checked), "one PASS for everything no longer ticks off every task")
  ok(/not marked done/.test(await tasks({ action: "update", id: 1, status: "done", note: "checker PASS" })), "...so they can't be marked done yet")
  const used = "LIKE THE USER: started it from the shortcut, clicked New, saved, reopened -> the invoice was there"
  o = await back("checker", brief, `FAIL\n**T1: OK** - opened\n- T2: OK - saved and reopened\nT3: FAIL - prints a blank page\n${used}`)
  ok(list().items.map((i) => !!i.checked).join() === "true,true,false", "each task follows its own line, also when another one fails")
  ok(/T1 is now done/.test(await tasks({ action: "update", id: 1, status: "done", note: "T1: OK" })) && /not marked done/.test(await tasks({ action: "update", id: 3, status: "done", note: "x" })), "...the proven one can be marked done, the failed one not")
  await back("checker", brief, `PASS\nT2: OK | FAIL | NOT CHECKED\nT3: NOT CHECKED - no printer\n${used}`)
  ok(!list().items.find((i) => i.id === 2).checked && !list().items.find((i) => i.id === 3).checked, "a copied template line or NOT CHECKED is no OK")
  o = await back("checker", brief, "PASS\nAll good")
  ok(/Tell the user plainly/.test(o) && list().items.find((i) => i.id === 2).checked, "a model that leaves the lines out twice is not blocked for ever, but the gap is reported")
  await back("builder", "fix", "Changed it.")
  o = await back("checker", brief, "PASS\nT2: OK - by design it saves twice\nT3: OK - printed\n" + used)
  ok(!list().items.some((i) => i.status === "doing" && i.checked), "a PASS that excuses a problem still counts for nothing")
  o = await back("checker", brief, "PASS\nT2: OK - saved\nT3: OK - printed\nLIKE THE USER: not possible - there is no screen here")
  ok(/Nobody has used the result/.test(o) && list().items.find((i) => i.id === 3).checked, "'not possible' is accepted and passed on for the final report")
  const saved = fs.readdirSync(`${X}/reports`).filter((f) => /checker/.test(f)).map((f) => read(`${X}/reports/${f}`)).join("\n")
  ok(/FAIL only if it does not open/.test(saved) && !saved.includes("<user-request>"), "saved reports keep the brief without the added request")
}

console.log("Big jobs in parts, and no wish lost")
{
  const mk = (n) => { const d = path.join(tmp, "proj", n); fs.mkdirSync(d, { recursive: true }); return d }
  const small = mk("small-app"), big = mk("big-app"), fresh = mk("new-app")
  fs.writeFileSync(small + "/a.js", "1")
  for (let i = 0; i < 210; i++) fs.writeFileSync(`${big}/f${i}.c`, "x")
  const REQ = "Make my old puzzle program run on this computer again. Use the drawings and animations in the Art folder for the pieces. Never change anything inside the Art folder. " +
    "It was written long ago by a friend of mine.\nGoals:\n1: the menu opens\n2: a puzzle starts\n3: pieces snap together\n4: the score is saved\n5: sound plays"
  const LONG = REQ + "\nIts story: " + "It came on a disk in a blue box, a gift from an uncle. ".repeat(20)
  const goals = ["the menu opens", "a puzzle starts", "pieces snap together", "the score is saved", "sound plays"]
  const job = async (dir, id, REQ = LONG, items = goals) => {
    sessions[id] = {}
    const x = await plugin.server({ ...ctx, directory: dir })
    await x["chat.message"]({ sessionID: id, agent: "coordinator" }, { parts: [{ type: "text", text: REQ }] })
    const tasks = (a) => x.tool.tasks.execute(a, { sessionID: id })
    const first = await tasks({ action: "start", request: REQ, items })
    const full = async (prompt) => { const o = { args: { subagent_type: "builder", prompt } }; try { await x["tool.execute.before"]({ sessionID: id, tool: "task" }, o); return o.args.prompt } catch (e) { return "REFUSED " + e.message } }
    const send = async (prompt) => (await full(prompt)).split("\n\n[Memory System - the user also wrote this")[0]
    const back = (subagent_type, output) => x["tool.execute.after"]({ sessionID: id, tool: "task", args: { subagent_type, prompt: "p" } }, { output })
    return { x, tasks, first, send, full, back }
  }
  const all = async (j, status) => { for (let id = 1; id <= 5; id++) await j.tasks({ action: "update", id, status }) }
  const b = await job(big, "big1")
  // Nothing in a big folder was ever built or run: the first builder has to try it, whatever words the brief uses.
  sessions.ses_b = { parentID: "big1" }
  const list = () => JSON.parse(read(`${HOME}/memory/projects/big-app/tasks.json`))
  const ran = async (command, output, exit) => { const o = { output, metadata: { exit } }; await b.x["tool.execute.after"]({ sessionID: "ses_b", tool: "bash", args: { command } }, o) }
  await b.x["chat.message"]({ sessionID: "ses_b", agent: "researcher" }, { parts: [{ type: "text", text: "look" }] })
  ok(/^REFUSED.*TRY FIRST:/.test(await b.send("TASK T1: a new program. The old code is too old - remake, don't port it.")), "a brief that replaces a big project is refused when nobody has built or run that project")
  ok(/Do not write a replacement in this step/.test(await b.send("TRY FIRST: build the old code on a copy")), "...a brief that tries it first goes out, with the order spelled out")
  await b.back("builder", "I read the project files. Too old.")
  for (const [c, out] of [["python --version", "3.12"], ["Get-Content build.bat", "x"], ["Copy-Item build.bat F:/copy/build.bat", ""], ["pip install scons", "ok"], [`cmd /c "call vcvarsall.bat x86 >nul"`, ""], ["msbuild old.sln", "'msbuild' is not recognized as an internal or external command"]]) await ran(c, out, 0)
  ok(!list().tried && /^REFUSED/.test(await b.send("TASK T1: a new program with a new menu")), "...a version, a copy, an install or a missing tool is no try, and neither is a report without one")
  await ran("Copy-Item old F:/copy -Recurse; & \"C:\\Program Files\\VS\\MSBuild.exe\" F:/copy/old.sln /m", "error C1083: cannot open include file", 1)
  const give = "TASK T1: remake the menu, we chose that"
  let q = await b.send(give)
  ok(!list().tried && /^REFUSED.*\(once\).*C1083.*not that it can't/.test(q) && await b.send(give) === give, "...one failed build with nothing repaired is asked about once, then the choice is free")
  // The helper that tries: no "stop investigating", the error is the next step, and repairing it settles the question.
  sessions.ses_t = { parentID: "big1" }
  await b.x["chat.message"]({ sessionID: "ses_t", agent: "builder" }, { parts: [{ type: "text", text: "TASK: TRY FIRST - build the old code on a copy. Stop after the first blocking error." }] })
  const t1 = async (tool, args, output, exit) => { const o = { output, metadata: { exit } }; await b.x["tool.execute.before"]({ sessionID: "ses_t", tool }, { args }); await b.x["tool.execute.after"]({ sessionID: "ses_t", tool, args }, o); return o.output }
  let nag = ""
  for (let i = 0; i < 20; i++) nag += await t1("read", { filePath: "x" }, "y")
  ok(!/Memory System/.test(nag), "a helper that tries existing code is not told to stop looking, and its reading is not refused")
  q = await t1("bash", { command: "msbuild copy/old.sln | Select-Object -First 9" }, "a.c(3): error C2440: 'return'", 0)
  ok(/names the next step/.test(q) && !list().tried, "...a failed build (seen in the output, the exit code said 0) points to the next step")
  await t1("edit", { filePath: big + "/f1.c" }, "ok")
  q = await t1("bash", { command: "msbuild copy/old.sln" }, "b.c(9): error C2065: 'x'", 1)
  ok(!/names the next step/.test(q) && /old.sln/.test((list().tried || {}).command), "...repaired and built again: that is a real try, also when errors are left")
  q = await b.full("TASK T1: the menu")
  ok(/the user also wrote this/.test(q) && /Never change anything inside the Art folder/.test(q) && !/friend of mine/.test(q), "a builder gets the user's words that no task holds")
  b.first = b.first.split("# Task list")[0]            // the list below it repeats the whole request
  ok(/Art folder for the pieces/.test(b.first) && /Never change anything inside/.test(b.first) && !/- the menu opens/.test(b.first) && !/friend of mine/.test(b.first), "start lists the wishes no task mentions, without the goals or the background")
  ok(/^REFUSED.*5 tasks at once/.test(await b.send("TASK T1-T5 (batch): build it all")), "a big project: one builder for T1-T5 is refused, also when they are not set to doing")
  await b.tasks({ action: "update", id: 1, status: "doing" })
  ok(await b.send("TASK T1: the menu") === "TASK T1: the menu", "...one part goes out unchanged")
  await all(b, "doing")
  ok(/^REFUSED/.test(await b.send("build")), "...five tasks set to doing are refused too")
  ok(/part by part/.test(await b.send("build")), "...and after two refusals it goes out with a warning (no endless loop)")
  const w = await job(mk("whole-app"), "whole1")
  ok(/^REFUSED.*5 tasks at once/.test(await w.send("Build the complete program: menu that opens, a puzzle starts, pieces snap together, score saved, sound plays.")) &&
    await w.send("Write the sound module: effects and music, one file.") === "Write the sound module: effects and music, one file.", "a brief without task numbers is measured by what it asks for")
  const s = await job(small, "small1"); await all(s, "doing")
  ok(/^REFUSED.*TRY FIRST:/.test(await s.send("Make a new program from scratch")), "a small project: only a brief that replaces it needs a try first")
  ok(await s.send("TASK T1-T5: five small changes") === "TASK T1-T5: five small changes", "a small existing project may still be done in one batch")
  const n = await job(fresh, "new1"); await all(n, "doing")
  ok(/^REFUSED.*new program/.test(await n.send("build all")), "a new program is not a small job")
  const m = await job(mk("fix-app"), "fix1"); await all(m, "doing"); await m.back("builder", "Built.")
  ok(await m.send("Fix the gaps in T1-T5") === "Fix the gaps in T1-T5", "fixes to tasks that are already built go to one builder")
  await m.back("checker", "PASS\nRan: all of it")
  for (let id = 1; id < 5; id++) await m.tasks({ action: "update", id, status: "done", note: "checker PASS" })
  let r = await m.tasks({ action: "update", id: 5, status: "done", note: "checker PASS" })
  ok(/last open task/.test(r) && /Art folder for the pieces/.test(r), "before the last task is closed, forgotten wishes are shown once more")
  r = await m.tasks({ action: "update", id: 5, status: "done", note: "checker PASS" })
  ok(/T5 is now done/.test(r), "...and the second time it is accepted")
  r = await s.tasks({ action: "add", items: ["use the drawings and animations in the Art folder for the pieces"] })
  ok(!/drawings and animations/.test(r.split("# Task list")[0]), "a wish that became a task is no longer listed")

  console.log("The same rules on ordinary work: an app, a website, a script, small fixes")
  const doingAll = async (j, n) => { for (let id = 1; id <= n; id++) await j.tasks({ action: "update", id, status: "doing" }) }
  const site = mk("web-site"); fs.writeFileSync(site + "/index.html", "<h1>x</h1>"); fs.writeFileSync(site + "/style.css", "h1{}")
  let k = await job(site, "site1", "Improve my bakery website: add an opening hours page, put a contact form on the home page, make it work on phones and replace the old logo with images/logo.svg.",
    ["an opening hours page", "a contact form on the home page", "it works on phones", "replace the old logo with images/logo.svg"])
  await doingAll(k, 4)
  let sent = "TASK T1-T4: add the page and the form, replace the old logo with the new one. Rewrite the intro text. Old browsers can't support grid, use a flex layout there."
  ok(await k.send(sent) === sent, "a website: page, form and logo go to one builder, unchanged")
  k = await job(mk("one-script"), "script1", "Write a script that reads sales.csv, adds up the amounts per month, writes report.csv and shows a clear message when the file is missing.",
    ["read sales.csv", "add up the amounts per month", "write report.csv", "a clear message when the file is missing"])
  await doingAll(k, 4)
  sent = "TASK T1-T4: write report.py from scratch."
  q = await k.send(sent)
  ok(q.startsWith(sent) && /one after the other/.test(q), "a small new script with four wishes is not cut up, only asked to go one by one")
  k = await job(mk("new-planner"), "planner1", "Make a planner app for my family. " + goals.join(". "), ["add people", "add events", "a week view", "reminders", "search", "print a week", "sharing"])
  await doingAll(k, 7)
  ok(/^REFUSED.*7 tasks at once/.test(await k.send("Build the app: T1-T7")) && await k.send("TASK T1") !== "" , "a whole new app is still built in parts")
  const shop = mk("big-shop"); for (let i = 0; i < 210; i++) fs.writeFileSync(`${shop}/f${i}.ts`, "x")
  const WANT = "Add to our shop: a wish list, a gift card at the checkout, a filter by colour, and an e-mail when something is back in stock."
  const wants = ["a wish list", "a gift card at the checkout", "a filter by colour", "an e-mail when something is back in stock"]
  k = await job(shop, "shop1", WANT, wants)
  q = await k.send("TASK T1: a wish list page with a new button. Guests can't use it; show the login page instead.")
  ok(q.startsWith("TASK T1") && /built, run or opened/.test(q), "new features in a big project are never refused, only asked to run it once before changing it")
  k = await job(shop, "shop2", WANT, wants)
  await k.x.tool.page_check.execute({ target: "" }, { sessionID: "shop2" })
  ok(/^REFUSED.*replaces what is already/.test(await k.send("TASK T1: replace the existing shop with a new app.")), "...but throwing the whole project away without running it is")
  k = await job(mk("old-tool"), "tool1", "Rewrite this program in Python, one file per part. It must read the same files, print the same report, and keep the same options as now.", ["read the same files", "print the same report", "keep the same options"])
  fs.writeFileSync(path.join(tmp, "proj", "old-tool", "main.pl"), "x"); fs.writeFileSync(path.join(tmp, "proj", "old-tool", "main.rb"), "x")
  ok(!/^REFUSED/.test(await k.send("TASK T1: rewrite the whole program in Python")), "a rewrite the user asked for in so many words is their choice")
  // The checker's extra lines
  await doingAll(k, 3)
  const cn = { args: { subagent_type: "checker", prompt: "check" } }
  await b.x["tool.execute.before"]({ sessionID: "big1", tool: "task" }, cn)
  ok(/a script or command: run it on real input; a library or service/.test(cn.args.prompt) && /ALSO ASKED:[\s\S]*Art folder for the pieces/.test(cn.args.prompt), "the checker is told how to use any kind of result, and gets the wishes no task holds")
  // More time only for what really is a build
  const time = async (command) => { const o = { args: { command } }; await k.x["tool.execute.before"]({ sessionID: "tool1", tool: "bash" }, o); return o.args.timeout }
  ok(await time("Get-ChildItem dist; Get-Content build.bat") === undefined && await time("node --check src/build.js; Get-Content notes.md") === undefined &&
    await time("cmd /c build.bat > build.log 2>&1; Get-Content build.log") === 1800000 && await time("cd app; npm install") === 1800000, "listing or reading a build script gets no extra time, running it does")
}

console.log("Helpers only stop programs they started")
if (process.platform === "win32") {
  const cp = await import("node:child_process")
  const x = await plugin.server({ ...ctx, directory: PROJ })
  sessions.own1 = { parentID: "s1" }
  await x["chat.message"]({ sessionID: "own1", agent: "checker" }, { parts: [{ type: "text", text: "check it. Close own-asked first." }] })
  const name = `own-test-prog-${process.pid}`, exe = path.join(tmp, name + ".exe"), exe2 = path.join(tmp, "own-asked.exe")
  for (const f of [exe, exe2]) fs.copyFileSync("C:/Windows/System32/PING.EXE", f)
  const run = async (command, act) => {
    try { await x["tool.execute.before"]({ sessionID: "own1", tool: "bash" }, { args: { command } }) } catch (e) { return String(e.message) }
    const r = act ? act() : ""
    await x["tool.execute.after"]({ sessionID: "own1", tool: "bash", args: { command } }, { output: "", metadata: { exit: 0 } })
    return r || ""
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const users = [exe, exe2].map((f) => cp.spawn(f, ["-n", "120", "127.0.0.1"], { stdio: "ignore", windowsHide: true }))   // stands for a program of the user
  await wait(2500)
  let mine = 0
  try {
    mine = +(await run("start it", () => cp.execFileSync("powershell.exe", ["-NoProfile", "-Command", `(Start-Process '${exe}' -ArgumentList '-n','120','127.0.0.1' -WindowStyle Hidden -PassThru).Id`], { encoding: "utf8" })))
    const [u, askedFor] = users.map((c) => c.pid)
    const byName = [`Stop-Process -Name ${name} -Force`, `Get-Process ${name} -ErrorAction SilentlyContinue | Stop-Process -Force`, `taskkill /F /IM ${name}.exe 2>$null`,
      `Get-Process | Where-Object { $_.ProcessName -match '${name}' } | Stop-Process -Force`, `$ps = Get-Process ${name}; foreach ($p in $ps) { Stop-Process -Id $p.Id -Force }`]
    const all = await Promise.all(byName.map((c) => run(c)))
    ok(all.every((r) => r.includes(`number ${u}`) && r.includes(`Stop-Process -Id ${mine}.`)), "stopping by name is refused in five spellings while the user has the same program open, and the helper's own number is named")
    const [one, other, both, quiet, none, every] = await Promise.all([run(`Stop-Process -Id ${mine} -Force`), run(`taskkill /PID ${u} /F`), run(`Stop-Process -Id ${mine},${u}`),
      run("Stop-Process -Name own-asked"), run("Stop-Process -Name no-such-program-here"), run("Get-Process | Stop-Process")])
    ok(one === "" && /did not start/.test(other) && /did not start/.test(both), "...its own program may be stopped by number, the user's may not")
    ok(quiet === "" && none === "" && /without saying which/.test(every), "...a program the user asked to close and a name nobody runs are fine, \"every program\" is not")
    ok(await run("$p = Start-Process app -PassThru; Start-Sleep 5; if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }") === "" && await run("Select-String kill notes.md") === "", "start, wait and stop in one command goes through, and so does the word \"kill\"")
    users[0].kill(); await wait(500)
    ok(await run(byName[0]) === "", "...once only the helper's own copy runs, its name is fine too")
    ok(/did not start/.test(await run(`Stop-Process -Id ${process.pid}`)), "Kilo itself can't be stopped")
  } finally { for (const c of users) c.kill(); try { if (mine) process.kill(mine) } catch {} }
} else console.log("  (skipped: needs Windows)")

console.log("Git Bash paths, stopped commands, refused calls")
{
  const before = async (tool, args) => { await h["tool.execute.before"]({ sessionID: "s1", tool, callID: "p1" }, { args }); return args }
  if (process.platform === "win32") {
    const drive = PROJ[0].toUpperCase(), rest = fwd(PROJ).slice(2), unix = `/${drive.toLowerCase()}${rest}/a b.txt`, real = `${drive}:${rest}/a b.txt`
    ok((await before("write", { filePath: unix, content: "x" })).filePath === real && (await before("read", { filePath: unix.replace(/^\/./, (x) => x.toUpperCase()) })).filePath === real, "/f/... becomes F:/... for the file tools")
    ok((await before("edit", { filePath: "/mnt" + unix })).filePath === real && (await before("grep", { pattern: "/c/x", path: "/" + real })).path === real, "...also as /mnt/f/... and /F:/...")
    ok((await before("grep", { pattern: "/c/x", path: "src" })).pattern === "/c/x" && (await before("glob", { pattern: unix })).pattern === real, "...a search text is left alone, a file pattern is not")
    ok((await before("write", { filePath: "/tmp/x.txt" })).filePath === fwd(os.tmpdir()) + "/x.txt" && (await before("bash", { command: "ls /c/x", workdir: `/${drive.toLowerCase()}/` })).workdir === drive + ":/", "/tmp is the temp folder, and a command's work folder is corrected too")
    ok((await before("apply_patch", { patchText: `*** Begin Patch\n*** Add File: ${unix}\n+/c/x\n*** End Patch` })).patchText === `*** Begin Patch\n*** Add File: ${real}\n+/c/x\n*** End Patch`, "a patch gets its file names corrected, not its text")
    const same = ["src/a.txt", "F:\\x\\a.txt", "/home/me/a.txt", "/data/a.txt", "\\\\server\\x"]
    ok((await Promise.all(same.map((x) => before("read", { filePath: x })))).every((a, i) => a.filePath === same[i]), "other paths stay as they are")

    const bash = ["C:/Program Files/Git/usr/bin/bash.exe", `${process.env.LOCALAPPDATA}/Programs/Git/usr/bin/bash.exe`].find((x) => fs.existsSync(x))
    if (bash) {
      const { spawn } = await import("node:child_process")
      const start = async (callID, own) => { const o = { env: {} }; if (own) await h["shell.env"]({ sessionID: "s1", callID, cwd: PROJ }, o); return spawn(bash, ["-c", "/usr/bin/sleep 60"], { env: { ...process.env, ...o.env }, stdio: "ignore" }) }
      const gone = (c) => c.exitCode !== null || c.signalCode !== null
      const kids = [await start("k1", true), await start("k2", true), await start("k3", true), await start("k4", false)]
      try {
        await wait(1200)
        const state = { status: "error", error: "Unknown: ChildProcess.kill (sleep 60 )", input: { command: "sleep 60" }, time: { start: 1000, end: 121500 } }
        await h.event({ event: { type: "message.part.updated", properties: { part: { type: "tool", tool: "bash", callID: "k1", sessionID: "s1", state } } } })
        await h["tool.execute.after"]({ sessionID: "s1", tool: "bash", callID: "k2", args: { command: "x" } }, { output: "started" })
        await h["tool.execute.after"]({ sessionID: "s1", tool: "bash", callID: "k3", args: { command: "y" } }, { output: "a\n<shell_metadata>\nshell tool terminated command after exceeding timeout 120000 ms.\n</shell_metadata>" })
        await wait(500)
        ok(gone(kids[0]) && gone(kids[2]), "what a stopped command left running is ended")
        ok(!gone(kids[1]) && !gone(kids[3]), "...a command that ended normally keeps its background program, and other programs are not touched")
        const again = { command: "sleep 60" }; await before("bash", again)
        ok(again.timeout === 1800000, "...and the stopped command gets more time when it is run again")
      } finally { for (const c of kids) c.kill() }
    } else console.log("  (skipped: no Git Bash)")
  } else ok((await before("write", { filePath: "/f/x.txt" })).filePath === "/f/x.txt", "outside Windows /f/... is a real folder")

  const show = async (sid, tool, error, extra = {}) => {
    const m = [{ info: { role: "assistant", id: "m1", sessionID: sid }, parts: [{ type: "tool", tool, callID: "c1", state: { status: "error", input: {}, time: { start: 0, end: 200 }, error, ...extra } }] }]
    await h["experimental.chat.messages.transform"]({}, { messages: m }); await h["experimental.chat.messages.transform"]({}, { messages: m }); return m[0].parts[0].state.error
  }
  const RULE = 'The user has specified a rule which prevents you from using this specific tool call. {"permission":"edit","action":"deny"}'
  const w = await show("s1", "write", RULE), b = await show("s1", "bash", RULE)
  ok(!/Memory System/.test(w + b), "the main chat may write and run things itself: nothing tells it to leave that to a helper")
  sessions.rc = { parentID: "s1" }; await say("rc", "checker", "check it"); sessions.rb = { parentID: "s1" }; await say("rb", "builder", "build it")
  ok(/look and report/.test(await show("rc", "edit", RULE)) && await show("rb", "edit", RULE) === RULE, "...a checker is told to report the change, a builder without edit tool stays a setup fault")
  const kill = "Unknown: ChildProcess.kill (x )", time = { start: 0, end: 121000 }
  ok(/time limit \(120 s\)[^]*much more time/.test(await show("s1", "bash", kill, { input: { command: "npm test" }, time })) && /stopped before it ended/.test(await show("s1", "bash", kill)), "Kilo's \"ChildProcess.kill\" is explained")
  const drives = ["find / -name x.js -not -path '/proc/*' 2>/dev/null", "ls -la; find /c -name x", "Get-ChildItem C:\\ -Recurse -Filter x.js", "Get-ChildItem -Path F:\\ -Filter build.ps1 -Recurse", "dir /s C:\\", "where.exe /r C:\\ cl.exe", "grep -r foo /"]
  const narrow = ["find . -name x", "find /c/work -name x", "Get-ChildItem C:\\ ", "Get-ChildItem C:\\work -Recurse", "where.exe /r F:\\Tools cl.exe", "npm test", "grep -r / src"]
  const told = async (command) => /Searching a whole drive/.test(await show("s1", "bash", kill, { input: { command }, time }))
  const hits = [], misses = []
  for (const c of drives) if (!await told(c)) misses.push(c)
  for (const c of narrow) if (await told(c)) hits.push(c)
  ok(!hits.length && !misses.length, "a search of a whole drive is told apart from one in a folder" + (hits.length + misses.length ? `: ${hits} | ${misses}` : ""))
  const o = { output: "<shell_metadata>\nshell tool terminated command after exceeding timeout 120000 ms.\n</shell_metadata>" }
  await h["tool.execute.after"]({ sessionID: "s1", tool: "bash", args: { command: drives[0] } }, o)
  ok(/smaller|one likely folder/.test(o.output) && (await before("bash", { command: drives[0] })).timeout === undefined && (await before("bash", { command: "find / -name build.sh" })).timeout === undefined, "...and gets no extra time when it is repeated")
}

console.log("The main chat works itself")
{
  const dir3 = path.join(tmp, "proj", "direct"); fs.mkdirSync(dir3, { recursive: true })
  const k = await plugin.server({ ...ctx, directory: dir3 })
  const said = (text, id = "dir") => k["chat.message"]({ sessionID: id, agent: "code" }, { parts: [{ type: "text", text }] })
  const tasks = (a) => k.tool.tasks.execute(a, { sessionID: "dir" })
  const edit = async (id = "dir") => { const a = { filePath: path.join(dir3, "a.js"), content: "1" }; try { await k["tool.execute.before"]({ sessionID: id, tool: "write", callID: "w" }, { args: a }) } catch (e) { return e.message } await k["tool.execute.after"]({ sessionID: id, tool: "write", callID: "w", args: a }, { output: "ok" }); return "" }
  const sys = async (id = "dir") => { const o = { system: [] }; await k["experimental.chat.system.transform"]({ sessionID: id }, o); return o.system.join("\n") }
  const REQ = "Make a script that adds up numbers. Say Total: 12.50 at the end."
  await said(REQ)
  await tasks({ action: "start", request: REQ, items: ["adds up numbers", "says Total: 12.50", "a third wish"] })
  ok(await edit() === "", "it may write files")
  const doing = await tasks({ action: "update", ids: [1, 2, 3], status: "doing" })
  ok(/T1, T2, T3 are now doing/.test(doing) && !/word for word/.test(doing), "several tasks change in one call, and the answer does not repeat the request")
  ok(/no task T9/.test(await tasks({ action: "update", ids: [1, 9], status: "done", note: "x" })) && /3 task\(s\) still|\[~\] T1/.test(await tasks({ action: "show" })), "a wrong number changes nothing")
  ok(/T1, T2 are now done/.test(await tasks({ action: "update", ids: [1, 2], status: "done", note: "ran it: Total: 12.50" })), "its own proof is enough, no checker needed")
  const last = await tasks({ action: "update", id: 3, status: "done", note: "ran it" })
  ok(/T3 is now done/.test(last) && /sentence by sentence/.test(last) && last.includes(REQ), "with the last task it sees the user's words once more")
  const before = await sys()
  await k.event({ event: { type: "session.compacted", properties: { sessionID: "dir" } } })
  const after = await sys()
  ok(!/<your-work>/.test(before) && /<your-work>/.test(after) && /a\.js/.test(after), "after a summary it is told which files it changed")
  await said("Check this project for mistakes", "look"); sessions.look = {}
  const no = await edit("look")
  ok(/asks for an answer/.test(no) && await edit("look") === "", "asked only to look, the first change is refused, once")
  sessions.lim = {}
  await said("Please write tests for hours.js. The code itself is right, please don't change it.", "lim")
  ok(await edit("lim") === "", "a limit (\"don't change it\") in a request for work is not taken for a wish to only look")
  sessions.slow = {}; await said("Translate this script to another language", "slow")
  await tasks({ action: "add", items: ["translate it"] })
  const step = async () => { const o = { output: "x" }; await k["tool.execute.after"]({ sessionID: "slow", tool: "bash", callID: "b", args: { command: "node probe.js" } }, o); return o.output }
  const outs = []; for (let n = 0; n < 45; n++) outs.push(await step())
  ok(outs.map((o, n) => /simple version that runs/.test(o) ? n + 1 : 0).filter(Boolean).join() === "20,40", "preparing without end: it is asked for a first simple version")
  await said("go on", "slow"); await wait(20); fs.writeFileSync(path.join(dir3, "made-by-a-script.js"), "1"); let more = ""; for (let n = 0; n < 25; n++) more += await step()
  ok(!/simple version/.test(more), "...not once something exists")
  await said("ok, fix it", "look")
  ok(await edit("look") === "", "...and a go-ahead opens it")
}

console.log("A helper sent to make the task list")
{
  const dir2 = path.join(tmp, "proj", "list-app"); fs.mkdirSync(dir2, { recursive: true })
  const k = await plugin.server({ ...ctx, directory: dir2 })
  await k["chat.message"]({ sessionID: "lst", agent: "code" }, { parts: [{ type: "text", text: "make a tool" }] })
  const send = async (description, prompt) => { try { await k["tool.execute.before"]({ sessionID: "lst", tool: "task" }, { args: { subagent_type: "builder", description, prompt } }); return "" } catch (e) { return e.message } }
  const brief = ["Plan wordcount project tasks", "Create the project task list for the wordcount project. Then update each task to status doing."]
  ok(await send("Build it", "TASK T1: write wordcount.js. DONE MEANS: it prints the number of tasks.") === "", "an ordinary brief goes out")
  ok(/Call `tasks` yourself/.test(await send(...brief)), "a brief that only asks for the task list is sent back with the next step")
  ok(await send(...brief) === "", "...once: a program may have a task list of its own")
}

if (process.platform === "win32") {
  console.log("Start AI's tool check")
  const http = await import("node:http"), { spawn } = await import("node:child_process")
  const src = read(SRC + "/start-ai.ps1").match(/function Test-ToolUse[\s\S]*?\n\}/)[0]
  const file = path.join(tmp, "tooltest.ps1")
  fs.writeFileSync(file, `param($port)\nfunction Say($t, $c) { Write-Output $t }\n${src}\n$m = '{"thinking_budget":2048,"sampling":{"_note":"x","temperature":0.6,"top_k":20}}' | ConvertFrom-Json\nTest-ToolUse "http://127.0.0.1:$port" "m" @{} $m\n`)
  const check = async (answers) => {
    const asked = []
    const srv = http.createServer((q, r) => { let x = ""; q.on("data", (c) => x += c).on("end", () => { asked.push(JSON.parse(x)); const a = answers[Math.min(asked.length, answers.length) - 1]
      r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ choices: [{ finish_reason: a === "cut" ? "length" : "stop", message: a === "tool" ? { tool_calls: [{ function: { name: "get_time", arguments: "{}" } }] } : { content: "It is noon." } }] })) }) })
    await new Promise((r) => srv.listen(0, "127.0.0.1", r))
    const p = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file, String(srv.address().port)]); let out = ""
    p.stdout.on("data", (d) => out += d); await new Promise((r) => p.on("close", r)); srv.close()
    return { out, asked }
  }
  const good = await check(["tool"]), late = await check(["text", "tool"]), bad = await check(["text"]), cut = await check(["cut"])
  const q = good.asked[0]
  ok(/Tools: OK/.test(good.out) && good.asked.length === 1 && !q.chat_template_kwargs && !q.reasoning_effort && q.max_tokens === 3072 && q.temperature === 0.6 && q.top_k === 20 && !("_note" in q), "the model is asked like Kilo asks it: thinking on, its own settings, room to think")
  ok(/Tools: OK/.test(late.out) && /WARNING/.test(bad.out) && bad.asked.length === 2, "one miss is tried again, two misses are a warning")
  ok(!/WARNING|Tools: OK/.test(cut.out) && /not clear/.test(cut.out), "thinking that ran out of room is no warning")
}

console.log("Moved project folders")
{
  const reg = `${HOME}/memory/projects/_folders.json`, folders = () => JSON.parse(read(reg))
  const a = path.join(tmp, "old-place", "moved-app"), b = path.join(tmp, "new-place", "moved-app"), c = path.join(tmp, "third", "moved-app")
  fs.mkdirSync(a, { recursive: true }); fs.writeFileSync(a + "/x.txt", "x")
  await plugin.server({ ...ctx, directory: a })
  fs.mkdirSync(path.dirname(b)); fs.renameSync(a, b)
  await plugin.server({ ...ctx, directory: b })
  const mine = Object.entries(folders()).filter(([k]) => k.endsWith("/moved-app"))
  ok(mine.length === 1 && mine[0][1] === "moved-app" && mine[0][0].includes("/new-place/"), "a project folder that was moved keeps its memory")
  ok(/^Folder: .*new-place/m.test(read(`${HOME}/memory/projects/moved-app/memory.md`)), "...and its memory names the new folder")
  fs.rmSync(b, { recursive: true }); fs.mkdirSync(c, { recursive: true })
  await plugin.server({ ...ctx, directory: c })
  ok(Object.entries(folders()).some(([k, v]) => k.includes("/third/") && v !== "moved-app"), "a new, empty folder does not inherit the memory of a deleted project")
}

console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed")
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}   // Windows may still hold a file open
process.exit(failed ? 1 : 0)
