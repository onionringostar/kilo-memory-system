// Self-test for the Memory System plugin (for maintainers). Run:  node system/tests/test-plugin.mjs
// It builds a throw-away Memory System folder in your temp directory, drives the plugin the way Kilo does,
// and checks the results. The GitHub part uses a fake "gh" and a local folder instead of github.com
// (skipped on Windows, where the fake gh script cannot run). Nothing on your PC is touched.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(here, "..")
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "memsys-test-"))
const HOME = path.join(tmp, "home")
const PROJ = path.join(tmp, "proj", "my-app")
const BARE = path.join(tmp, "bare")
fs.mkdirSync(HOME + "/settings", { recursive: true })
fs.mkdirSync(HOME + "/system", { recursive: true })
fs.mkdirSync(PROJ, { recursive: true })
fs.mkdirSync(BARE, { recursive: true })
fs.cpSync(SRC + "/rules", HOME + "/system/rules", { recursive: true })
fs.cpSync(SRC + "/templates", HOME + "/system/templates", { recursive: true })
fs.mkdirSync(HOME + "/memory", { recursive: true })
fs.writeFileSync(HOME + "/memory/about-me.md", "# About me\n- I like tea\n")

const fwd = (p) => p.replace(/\\/g, "/")
process.env.MEMORY_SYSTEM_HOME = fwd(HOME)
const canFakeGh = process.platform !== "win32"
if (canFakeGh) {
  const bin = path.join(tmp, "bin")
  fs.mkdirSync(bin)
  fs.writeFileSync(bin + "/gh", `#!/bin/bash
[ "$1" = "--version" ] && { echo "gh fake"; exit 0; }
case "$1 $2" in
 "auth status"|"auth setup-git") exit 0;;
 "api user") echo "tester"; exit 0;;
 "repo view") [ -d "${fwd(BARE)}/$3.git" ] && exit 0 || { echo "not found" >&2; exit 1; };;
 "repo create") mkdir -p "${fwd(BARE)}/$3.git" && git init -q --bare -b main "${fwd(BARE)}/$3.git"; exit 0;;
esac
echo "unexpected: $@" >&2; exit 1
`, { mode: 0o755 })
  process.env.PATH = bin + path.delimiter + process.env.PATH
  process.env.MEMORY_GITHUB_URL_BASE = "file://" + fwd(BARE) + "/"
  process.env.MEMORY_PUSH_DELAY_MS = "800"
  fs.writeFileSync(HOME + "/settings/github-backup.json", '{"enabled": true}')
}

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
await wait(1500)

console.log("Projects and memory")
const slug = "my-app"
ok(fs.existsSync(`${HOME}/memory/projects/${slug}/memory.md`), "project memory file is created for a new folder")

const big = "Build a recipe app with these features: " + "x".repeat(600)
await h["chat.message"]({ sessionID: "s1", agent: "code" }, { parts: [{ type: "text", text: big }] })
ok(read(`${HOME}/memory/projects/${slug}/current-request.md`).includes("Build a recipe app"), "a long request is saved word for word")
const sys = { system: [] }
await h["experimental.chat.system.transform"]({ sessionID: "s1" }, sys)
const text = sys.system.join("\n")
ok(text.includes("I like tea"), "about-me is loaded into the AI's instructions")
ok(text.includes("HOW YOU WORK"), "coordinator rules are loaded")
ok(/NOT a description of the project/.test(text), "saved request is labelled as what the user asked, not as facts")

console.log("Helpers")
await h["chat.message"]({ sessionID: "kid", agent: "builder" }, { parts: [{ type: "text", text: "Helper instruction ".repeat(60) }] })
ok(!read(`${HOME}/memory/projects/${slug}/current-request.md`).includes("Helper instruction"), "a helper's instructions never overwrite the saved request")
const hs = { system: [] }
await h["experimental.chat.system.transform"]({ sessionID: "kid" }, hs)
ok(/YOU ARE A HELPER/.test(hs.system.join("\n")) && !/I like tea/.test(hs.system.join("\n")), "helpers get the short helper rules, not the user's memory")

console.log("Journal, edits and nudges")
await h["chat.message"]({ sessionID: "s1", agent: "code" }, { parts: [{ type: "text", text: "add a title" }] })
await h["tool.execute.after"]({ sessionID: "s1", tool: "write", args: { filePath: PROJ + "/index.html" } }, { output: "ok" })
fs.writeFileSync(PROJ + "/index.html", "<h1>hi</h1>")
await h["experimental.text.complete"]({ sessionID: "s1" }, { text: "Added the title and checked it." })
await h.event({ event: { type: "session.idle", properties: { sessionID: "s1" } } })
const journal = read(`${HOME}/memory/projects/${slug}/journal.md`)
ok(/Asked: add a title/.test(journal) && /Files changed: index\.html/.test(journal), "journal records the request and changed files")

await h["chat.message"]({ sessionID: "s1", agent: "code" }, { parts: [{ type: "text", text: "check the code" }] })
await h["experimental.text.complete"]({ sessionID: "s1" }, { text: "Let me look at the files now." })
await h.event({ event: { type: "session.idle", properties: { sessionID: "s1" } } })
ok(ctx.nudges.length === 1 && /STOP now/.test(ctx.nudges[0]), "a reply that only announces a step gets one 'carry on' nudge that also says to stop after a report")
await h["chat.message"]({ sessionID: "s1", agent: "code" }, { parts: [{ type: "text", text: "Carry on" }] })   // the nudge itself
await h["experimental.text.complete"]({ sessionID: "s1" }, { text: "Which file do you mean?" })
await h.event({ event: { type: "session.idle", properties: { sessionID: "s1" } } })
ok(ctx.nudges.length === 1, "no nudge after the AI asked the user a question")

console.log("Compaction")
await h["chat.message"]({ sessionID: "s1", agent: "code" }, { parts: [{ type: "text", text: "do more work" }] })
for (let i = 0; i < 3; i++) await h["tool.execute.after"]({ sessionID: "s1", tool: "read", args: {} }, { output: "x" })
await h["experimental.session.compacting"]({ sessionID: "s1" }, { context: [] })
await h["experimental.text.complete"]({ sessionID: "s1" }, { text: "## Goal\nBuild the recipe app and then some more so that it is long enough to count as a real summary." })
await h.event({ event: { type: "session.compacted", properties: { sessionID: "s1" } } })
ok(/Build the recipe app/.test(read(`${HOME}/memory/projects/${slug}/handoff.md`)), "the compaction summary is saved as the hand-off note")
ok(/may be wrong/.test(read(`${HOME}/memory/projects/${slug}/handoff.md`)), "the hand-off note warns that it can be wrong")

console.log("Keeping requests small")
const mk = (i) => ({ info: { role: "assistant" }, parts: [{ type: "tool", state: { status: "completed", input: { f: i }, output: "y".repeat(12000) } }] })
const msgs = [{ info: { role: "user" }, parts: [{ type: "text", text: "audit" }] }]
for (let i = 0; i < 20; i++) msgs.push(mk(i))
await h["experimental.chat.messages.transform"]({}, { messages: msgs })
const chars = msgs.reduce((n, m) => n + m.parts.reduce((k, p) => k + JSON.stringify(p).length, 0), 0)
ok(chars / 3.2 < 40000, `20 big file reads are shrunk to fit the window (about ${Math.round(chars / 3.2)} tokens)`)
ok(msgs[msgs.length - 1].parts[0].state.output.length === 12000, "the newest result is kept whole")
const o = { output: "z".repeat(50000) }
await h["tool.execute.after"]({ sessionID: "s1", tool: "read", args: {} }, o)
ok(o.output.length < 12500, "a single huge tool result is cut")

if (canFakeGh) {
  console.log("GitHub backup (fake GitHub)")
  await wait(2500)
  const repos = fs.existsSync(BARE + "/tester") ? fs.readdirSync(BARE + "/tester") : []
  ok(repos.includes("my-app.git") && repos.includes("kilo-memory-backup.git"), "a new project and the memory folder each get a private repo")
  const { execFileSync } = await import("node:child_process")
  const ls = (r) => { try { return execFileSync("git", ["--git-dir", `${BARE}/tester/${r}`, "ls-tree", "-r", "--name-only", "HEAD"]).toString() } catch { return "" } }
  ok(/README\.md/.test(ls("my-app.git")) && /docs\/CHANGELOG\.md/.test(ls("my-app.git")) && /\.gitignore/.test(ls("my-app.git")), "the project repo has README, docs and .gitignore")
  ok(/about-me\.md/.test(ls("kilo-memory-backup.git")), "the memory backup contains about-me.md")
}

console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed")
process.exit(failed ? 1 : 0)
