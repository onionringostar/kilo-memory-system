// =====================================================================================
//  Memory System for Kilo
//  Gives every Kilo chat a permanent memory and a built-in team of helper agents.
//
//  You never need to edit this file. Your memory lives in plain text files here:
//      <Memory System folder>\memory\
//  (open them in Notepad any time - the AI reads them automatically).
//
//  What this plugin does, automatically, in the background:
//   1. At the start of every chat it loads your memory (who you are + this project's
//      memory + where you left off) into the AI's instructions, so it never starts blank.
//   2. After every reply it writes a short entry in the project's journal
//      (what you asked, what was done, which files changed).
//   3. When a chat gets too long and Kilo squeezes it ("compaction"), it saves the
//      summary as a hand-off note, so the next chat carries on from there.
//   4. It tells the main AI how to act as a coordinator and hand work to helpers.
// =====================================================================================
import fs from "node:fs"
import path from "node:path"
import os from "node:os"
import crypto from "node:crypto"
import { execFile } from "node:child_process"

const HOME = (process.env.MEMORY_SYSTEM_HOME || "F:/Projects/Memory System").replace(/\\/g, "/")
const MEM = HOME + "/memory"
const PROJECTS = MEM + "/projects"
const LOG = HOME + "/system/plugin-log.txt"

// How much of each memory file goes into the AI's instructions (characters).
const LIMIT = { about: 2500, project: 6000, handoff: 4500, journal: 1800, entries: 3, helperProject: 2500, request: 6000 }

// Agents that work for the main agent (they get the short "helper" instructions).
const HELPERS = new Set(["researcher", "builder", "checker", "general", "explore", "scout"])

// File-changing tools whose targets are recorded in the journal.
const EDIT_TOOLS = new Set(["edit", "write", "patch", "multiedit", "apply_patch", "notebook_edit"])

// ------------------------------------------------------------------ small helpers
function log(msg) {
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true })
    let old = ""
    try { old = fs.readFileSync(LOG, "utf8") } catch {}
    if (old.length > 200000) old = old.slice(-100000)
    fs.writeFileSync(LOG, old + `[${stamp()}] ${msg}\n`)
  } catch {}
}
function read(p) { try { return fs.readFileSync(p, "utf8") } catch { return "" } }
function write(p, s) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s) }
function append(p, s) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.appendFileSync(p, s) }
function stamp() {
  const d = new Date(), z = (n) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`
}
function win(p) { return process.platform === "win32" ? p.replace(/\//g, "\\") : p }
function clip(s, n, file) {
  s = (s || "").trim()
  if (s.length <= n) return s
  return s.slice(0, n) + `\n...(trimmed to save space - the full text is in ${win(file)})`
}
function oneLine(s, n) {
  s = (s || "").replace(/\s+/g, " ").trim()
  return s.length > n ? s.slice(0, n) + "..." : s
}
function safe(name, fn) {
  return async (...args) => {
    try { return await fn(...args) } catch (e) { log(`${name} failed: ${e && e.stack ? e.stack : e}`) }
  }
}

// ------------------------------------------------------------------ projects
// Every folder you open in Kilo is a "project". Its memory lives in memory/projects/<name>/.
const REGISTRY = PROJECTS + "/_folders.json"
function normDir(d) { return path.resolve(d || ".").replace(/\\/g, "/").replace(/\/+$/, "") }
function isInternalDir(d) {      // Kilo Desktop's own plugin workers - never a project
  return /\/kilo desktop\/plugins\//.test(normDir(d).toLowerCase())
}
function isGeneralDir(d) {
  const n = normDir(d).toLowerCase()
  if (/\/kilo desktop\/chats\//.test(n)) return true     // chats opened without a project folder
  const home = normDir(os.homedir()).toLowerCase()
  return !d || n === home || /^[a-z]:$/.test(n) || n === "" || n === "/" ||
    n.endsWith("/windows/system32") || n === normDir(HOME).toLowerCase() + "/memory"
}
function projectFor(dir) {
  let reg = {}
  try { reg = JSON.parse(read(REGISTRY) || "{}") } catch {}
  const key = isGeneralDir(dir) ? "(general)" : normDir(dir).toLowerCase()
  if (reg[key]) return ensureProject(reg[key], dir, key)
  let slug = key === "(general)" ? "general"
    : (path.basename(normDir(dir)).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "project")
  const taken = new Set(Object.values(reg))
  if (taken.has(slug)) slug += "-" + crypto.createHash("sha1").update(key).digest("hex").slice(0, 4)
  reg[key] = slug
  write(REGISTRY, JSON.stringify(reg, null, 2))
  const np = ensureProject(slug, dir, key)
  np.isNew = true                                  // first time this folder is opened
  return np
}
function ensureProject(slug, dir, key) {
  const folder = PROJECTS + "/" + slug
  const p = {
    slug, folder, dir: key === "(general)" ? "(no project folder - general chats)" : win(normDir(dir)),
    name: key === "(general)" ? "General chats" : path.basename(normDir(dir)),
    request: folder + "/current-request.md", memory: folder + "/memory.md", journal: folder + "/journal.md", handoff: folder + "/handoff.md",
  }
  if (!fs.existsSync(p.memory)) {
    const tpl = read(HOME + "/system/templates/project-memory.md") ||
      "# Project memory: {{NAME}}\nFolder: {{FOLDER}}\n\n## Goal\n\n## Current status\n\n## Decisions (and why)\n\n## Next steps\n\n## Notes\n"
    write(p.memory, tpl.replace(/{{NAME}}/g, p.name).replace(/{{FOLDER}}/g, p.dir).replace(/{{DATE}}/g, stamp()))
    log(`new project memory created: ${p.memory}`)
  }
  return p
}
function lastJournalEntries(file, n) {
  const parts = read(file).split(/\n(?=### )/).filter((x) => x.startsWith("### "))
  return parts.slice(-n).join("\n").trim()
}
function rotateJournal(file) {
  const s = read(file)
  if (s.length < 150000) return
  const cut = s.indexOf("\n### ", Math.floor(s.length / 2))
  if (cut < 0) return
  append(file.replace(/journal\.md$/, `journal-archive.md`), s.slice(0, cut + 1))
  write(file, "# Journal (automatic)\n(older entries moved to journal-archive.md)\n" + s.slice(cut + 1))
}


// ------------------------------------------------------------------ GitHub backup (optional)
// Turned on by "Set Up GitHub Backup.bat". Everything goes to PRIVATE repositories on your account:
//   - your memory folder  -> <you>/kilo-memory-backup
//   - every NEW project   -> its own repository, with README + docs/ kept up to date
// Changes are bundled: at most one upload every few minutes, never one per keystroke.
const SETTINGS = HOME + "/settings"
const GH_FLAG = SETTINGS + "/github-backup.json"
const GH_STATE = SETTINGS + "/github-projects.json"
const GH_BASE = process.env.MEMORY_GITHUB_URL_BASE || "https://github.com/"
const PUSH_DELAY = Number(process.env.MEMORY_PUSH_DELAY_MS) || 3 * 60 * 1000
const MEMORY_REPO = "kilo-memory-backup"

function run(cmd, args, cwd, timeout = 90000) {
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { cwd, timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, so, se) =>
        resolve({ ok: !err, out: String(so || "").trim(), err: String(se || (err && err.message) || "").trim() }))
    } catch (e) { resolve({ ok: false, out: "", err: String(e) }) }
  })
}
function readJson(p, d) { try { return JSON.parse(read(p) || "") } catch { return d } }
function ghEnabled() { const f = readJson(GH_FLAG, null); return !!(f && f.enabled) }

const tools = { checkedAt: 0, ok: false, git: "git", gh: "gh", owner: "" }
async function ghReady() {
  const flag = readJson(GH_FLAG, null)
  if (!flag || !flag.enabled) return false
  if (Date.now() - tools.checkedAt < 5 * 60 * 1000) return tools.ok
  tools.checkedAt = Date.now(); tools.ok = false
  const local = process.env.LOCALAPPDATA || ""
  const where = {
    git: ["git", "C:/Program Files/Git/cmd/git.exe", "C:/Program Files (x86)/Git/cmd/git.exe"],
    gh: ["gh", "C:/Program Files/GitHub CLI/gh.exe", local + "/Programs/GitHub CLI/gh.exe"],
  }
  for (const k of ["git", "gh"]) {
    let found = ""
    for (const c of where[k]) { if ((await run(c, ["--version"])).ok) { found = c; break } }
    if (!found) { log(`GitHub backup is on but ${k} is not installed - run "Set Up GitHub Backup.bat"`); return false }
    tools[k] = found
  }
  if (!(await run(tools.gh, ["auth", "status"])).ok) { log('GitHub backup is on but you are not signed in - run "Set Up GitHub Backup.bat"'); return false }
  const me = await run(tools.gh, ["api", "user", "--jq", ".login"])
  if (!me.ok || !me.out) { log("could not read the GitHub account name: " + me.err); return false }
  tools.owner = me.out
  await run(tools.gh, ["auth", "setup-git"])
  tools.ok = true
  return true
}

// Makes <dir> a git repository linked to a private GitHub repository. Returns the repo name or "".
async function ensureRepo(dir, name, desc, reuse) {
  const { git, gh, owner } = tools
  if (!fs.existsSync(dir + "/.git")) {
    const r = await run(git, ["init", "-b", "main"], dir)
    if (!r.ok) { log(`git init failed in ${dir}: ${r.err}`); return "" }
  }
  for (const [k, v] of [["user.name", "Kilo Memory System"], ["user.email", "memory-system@users.noreply.github.com"]]) {
    if (!(await run(git, ["config", k], dir)).out) await run(git, ["config", k, v], dir)
  }
  const rem = await run(git, ["remote", "get-url", "origin"], dir)
  if (rem.ok && rem.out) return rem.out
  const exists = async (n) => (await run(gh, ["repo", "view", `${owner}/${n}`], dir)).ok
  let repo = name
  if (!reuse && (await exists(repo))) repo = name + "-" + crypto.createHash("sha1").update(dir).digest("hex").slice(0, 4)
  if (!(await exists(repo))) {
    const c = await run(gh, ["repo", "create", `${owner}/${repo}`, "--private", "--description", desc], dir)
    if (!c.ok) { log(`could not create GitHub repo ${repo}: ${c.err}`); return "" }
    log(`created private GitHub repo ${owner}/${repo}`)
  }
  const a = await run(git, ["remote", "add", "origin", `${GH_BASE}${owner}/${repo}.git`], dir)
  if (!a.ok) { log(`git remote add failed: ${a.err}`); return "" }
  return repo
}

async function commitPush(dir, msg) {
  const { git } = tools
  await run(git, ["add", "-A"], dir)
  const st = await run(git, ["status", "--porcelain"], dir)
  if (st.out) {
    let c = await run(git, ["commit", "-m", msg], dir)
    if (!c.ok && /index\.lock|another git process/i.test(c.err)) {      // another Kilo window is using this repo
      await new Promise((r) => setTimeout(r, 3000))
      c = await run(git, ["commit", "-m", msg], dir)
    }
    if (!c.ok) { log(`git commit failed in ${dir}: ${c.err}`); return false }
  }
  let p = await run(git, ["push", "-u", "origin", "HEAD:main"], dir, 120000)
  if (!p.ok && /rejected|non-fast-forward|fetch first/i.test(p.err)) {   // e.g. restored on a new PC
    const pl = await run(git, ["pull", "--rebase", "origin", "main"], dir, 120000)
    if (!pl.ok) { await run(git, ["rebase", "--abort"], dir); log(`could not merge with GitHub in ${dir}: ${pl.err}`); return false }
    p = await run(git, ["push", "-u", "origin", "HEAD:main"], dir, 120000)
  }
  if (!p.ok) { log(`git push failed in ${dir}: ${p.err}`); return false }
  if (st.out) log(`uploaded to GitHub: ${dir}`)
  return true
}

const pushTimers = new Map()
function schedulePush(key, fn) {
  if (pushTimers.has(key) || !ghEnabled()) return
  const t = setTimeout(async () => {
    pushTimers.delete(key)
    try { await fn() } catch (e) { log(`github push (${key}) failed: ${e}`) }
  }, PUSH_DELAY)
  if (t.unref) t.unref()
  pushTimers.set(key, t)
}

async function pushMemory(msg) {
  if (!(await ghReady())) return
  const repo = await ensureRepo(MEM, MEMORY_REPO, "Private backup of my Kilo AI memory (Memory System)", true)
  if (!repo) return
  if (!fs.existsSync(MEM + "/README.md")) write(MEM + "/README.md",
    "# My AI memory (private backup)\n\nAutomatic backup of the Memory System `memory` folder.\n\n" +
    "- `about-me.md` - what the AI knows about me\n- `projects/<name>/` - memory, journal and hand-off notes per project\n\n" +
    "## Restore on a new PC\nInstall the Memory System, then in its folder run:\n\n    gh repo clone " + tools.owner + "/" + MEMORY_REPO + " memory\n")
  await commitPush(MEM, msg || `Memory update ${stamp()}`)
}

// ---- per-project repositories
const BAD_FOLDERS = new Set(["downloads", "documents", "desktop", "pictures", "videos", "music", "appdata", "onedrive", "program files", "windows"])
function tooBig(dir) {
  let n = 0
  const walk = (d) => {
    let list = []
    try { list = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const e of list) {
      if (e.name === ".git" || e.name === "node_modules") continue
      if (e.isDirectory()) walk(d + "/" + e.name); else n++
      if (n > 400) return
    }
  }
  walk(dir)
  return n > 400
}
function scaffoldProject(p, dir) {
  if (!fs.existsSync(dir + "/README.md")) write(dir + "/README.md",
    `# ${p.name}\n\n> Started ${stamp()} with Kilo and the Memory System.\n\n## What this is\n_(The AI fills this in as the project takes shape.)_\n\n` +
    `## How to run it\n_(Added once there is something to run.)_\n\n## Progress\n` +
    `- [docs/CHANGELOG.md](docs/CHANGELOG.md) - automatic log of what was done and when\n` +
    `- [docs/PROJECT-NOTES.md](docs/PROJECT-NOTES.md) - goal, status, decisions and next steps\n`)
  if (!fs.existsSync(dir + "/.gitignore")) write(dir + "/.gitignore",
    "# secrets and clutter never go to GitHub\n.env\n.env.*\n*.key\n*.pem\nnode_modules/\n__pycache__/\n*.pyc\n.venv/\nvenv/\n*.log\n.DS_Store\nThumbs.db\ntemp/\n")
  if (!fs.existsSync(dir + "/docs/CHANGELOG.md")) write(dir + "/docs/CHANGELOG.md", "# Changelog (written automatically after every piece of work)\n\n")
  syncNotes(p, dir)
}
function syncNotes(p, dir) {
  const m = read(p.memory).split("\n").filter((l) => !/^Folder:/i.test(l)).join("\n").trim()
  if (m) write(dir + "/docs/PROJECT-NOTES.md", m + "\n")
}
// Called when a project opens. Returns true if this project is backed up to its own repo.
async function setupProjectRepo(p, dir) {
  const key = normDir(dir).toLowerCase()
  const state = readJson(GH_STATE, {})
  if (state[key]) return true
  if (!(p.isNew || fs.existsSync(dir + "/.kilo-github"))) return false
  const n = normDir(dir).toLowerCase(), h = normDir(HOME).toLowerCase()
  if (isGeneralDir(dir) || n === h || n.startsWith(h + "/") || BAD_FOLDERS.has(path.basename(n)) || !fs.existsSync(dir)) return false
  if (!(await ghReady())) return false
  if (tooBig(dir)) { log(`GitHub backup skipped for ${dir}: folder has more than 400 files (put one project per folder)`); return false }
  if (fs.existsSync(dir + "/.git")) {
    const r = await run(tools.git, ["remote", "get-url", "origin"], dir)
    if (r.ok && r.out) { log(`GitHub backup skipped for ${dir}: it already has its own repository`); return false }
  }
  scaffoldProject(p, dir)
  const repo = await ensureRepo(dir, p.slug, `${p.name} - built with Kilo and the Memory System`, false)
  if (!repo) return false
  state[key] = { repo, since: stamp() }
  write(GH_STATE, JSON.stringify(state, null, 2))
  await commitPush(dir, "Start project")
  return true
}


// ------------------------------------------------------------------ keeping every request small enough
// A single step can add a lot (several files read at once). If the request is bigger than the model's
// window the model server refuses it ("message too long") and even compaction can't rescue the chat,
// because compaction needs the whole chat too. So before every request we shrink the OLDEST tool results
// (file contents, command output) until the chat fits. Your files are untouched; the AI just re-reads
// something if it needs it again.
const CTX_FILE = SETTINGS_DIR() + "/model-context.txt"
function SETTINGS_DIR() { return HOME + "/settings" }
const CHARS_PER_TOKEN = 3.2            // pessimistic, code and non-English text use more tokens per character
const FIXED_OVERHEAD = 18000           // tool descriptions + rules + memory sent with every request
const OUTPUT_RESERVE = 12288
const MAX_ONE_TOOL_OUTPUT = 12000      // characters
function windowTokens() {
  const n = parseInt((read(CTX_FILE) || "").trim(), 10)
  return n >= 8192 ? n : 65536
}
function partChars(p) {
  if (!p) return 0
  if (p.type === "text") return (p.text || "").length
  if (p.type === "tool" && p.state) {
    let n = 0
    try { n += JSON.stringify(p.state.input || {}).length } catch {}
    if (p.state.status === "completed" && typeof p.state.output === "string") n += p.state.output.length
    return n
  }
  return 0
}
function shrinkMessages(messages) {
  const budgetChars = Math.max(12000, windowTokens() - FIXED_OVERHEAD - OUTPUT_RESERVE) * CHARS_PER_TOKEN
  let total = 0
  for (const m of messages) for (const p of m.parts || []) total += partChars(p)
  if (total <= budgetChars) return 0
  let trimmed = 0
  const lastIdx = messages.length - 1
  for (let i = 0; i < lastIdx && total > budgetChars; i++) {       // oldest first, never the newest message
    for (const p of messages[i].parts || []) {
      if (total <= budgetChars) break
      if (p.type !== "tool" || !p.state || p.state.status !== "completed" || typeof p.state.output !== "string") continue
      if (p.state.output.length <= 400) continue
      const keep = p.state.output.slice(0, 300)
      const note = "\n...[older result removed to save space - run the tool again if you need it]"
      total -= p.state.output.length - (keep.length + note.length)
      p.state.output = keep + note
      trimmed++
    }
  }
  return trimmed
}

// ------------------------------------------------------------------ what the AI is told
function rulesFile(name) { return read(HOME + "/system/rules/" + name) }

function currentRequest(p) {
  try {
    if (Date.now() - fs.statSync(p.request).mtimeMs > 24 * 3600 * 1000) return ""
  } catch { return "" }
  return clip(read(p.request), LIMIT.request, p.request)
}
function mainSnapshot(p) {
  const about = clip(read(MEM + "/about-me.md"), LIMIT.about, MEM + "/about-me.md")
  const memory = clip(read(p.memory), LIMIT.project, p.memory)
  const handoff = clip(read(p.handoff), LIMIT.handoff, p.handoff)
  const journal = clip(lastJournalEntries(p.journal, LIMIT.entries), LIMIT.journal, p.journal)
  const rules = rulesFile("coordinator.md")
    .replace(/{{ABOUT_FILE}}/g, win(MEM + "/about-me.md"))
    .replace(/{{PROJECT_FILE}}/g, win(p.memory))
  return [
    "<memory-system>",
    "# YOUR PERMANENT MEMORY (loaded automatically - this is how you remember between chats)",
    "Everything below was saved in earlier chats. Treat it as things you already know. Never ask the user to repeat it.",
    "",
    `## About the user  [file: ${win(MEM + "/about-me.md")}]`,
    about || "(empty)",
    "",
    `## This project: ${p.name}  [file: ${win(p.memory)}]`,
    memory || "(empty)",
    "",
    "## Where the last long chat left off (automatic hand-off note - it can be out of date: if the journal below is newer, or the project memory says the work is finished, trust those instead)",
    handoff || "(none yet)",
    "",
    ...(currentRequest(p) ? [
      "## The user's latest big request, word for word (saved automatically so nothing gets lost when the chat is squeezed)",
      "This is only what the user ASKED FOR at that time. It is NOT a description of the project as it is now: statements in it about the code (names, bugs, gotchas) may be wrong or out of date - check the real files before relying on them.",
      "Check EVERY requirement in it before you say the work is finished. If the project memory says it is already finished, ignore this.",
      currentRequest(p), "",
    ] : []),
    "## Recent activity (automatic journal, newest last)",
    journal || "(nothing yet - this looks like the first chat in this project)",
    "</memory-system>",
    "",
    rules,
  ].join("\n")
}
function helperSnapshot(p) {
  const memory = clip(read(p.memory), LIMIT.helperProject, p.memory)
  return [rulesFile("helper.md"), "", `## Project background (read-only for you): ${p.name}`, memory].join("\n")
}

// ------------------------------------------------------------------ the plugin
const server = async (ctx) => {
  const dir = ctx.directory || ctx.worktree || process.cwd()
  if (isInternalDir(dir)) return {}                  // Kilo Desktop's internal worker: do nothing
  const project = projectFor(dir)
  log(`loaded for folder ${win(normDir(dir))} -> memory/projects/${project.slug}`)

  const sessions = new Map()            // sessionID -> { agent, request, lastText, snapshot, compacting }
  const changedFiles = new Set()        // files changed since the last journal entry (any agent)
  const agentModes = {}                 // from config: name -> mode
  const helpersUsed = []                // helpers the main agent called since the last journal entry
  const S = (id) => { if (!sessions.has(id)) sessions.set(id, {}); return sessions.get(id) }
  let managed = false                   // is this project backed up to its own GitHub repo?
  let commitMsg = "Update"
  const touchMemory = () => schedulePush("memory", () => pushMemory(`Memory update ${stamp()}`))
  const touchProject = () => { if (managed) schedulePush("project:" + dir, async () => {
    if (!(await ghReady())) return
    syncNotes(project, dir)
    await commitPush(dir, `${commitMsg} (${stamp()})`)
  }) }
  setupProjectRepo(project, dir).then((ok) => { managed = ok; touchMemory() }).catch((e) => log("github setup failed: " + e))
  const isHelperAgent = (agent) => !!agent && (HELPERS.has(agent) || agentModes[agent] === "subagent")

  function writeJournal(id) {
    const s = S(id)
    if (!s.request || (s.child || isHelperAgent(s.agent))) return
    const files = [...changedFiles].filter((f) => !/(^|[\\/])temp[\\/]/i.test(f))
    changedFiles.clear()
    const helpers = [...new Set(helpersUsed)]
    helpersUsed.length = 0
    const entry = [
      `### ${stamp()}`,
      `- Asked: ${oneLine(s.request, 400)}`,
      `- Result: ${oneLine(s.lastText, 700) || "(no text reply)"}`,
      helpers.length ? `- Helpers used: ${helpers.join(", ")}` : "",
      files.length ? `- Files changed: ${files.slice(0, 15).join(", ")}${files.length > 15 ? ` (+${files.length - 15} more)` : ""}` : "",
      "",
    ].filter((x) => x !== "").join("\n") + "\n"
    if (!fs.existsSync(project.journal)) write(project.journal, "# Journal (automatic - written after every reply)\n\n")
    append(project.journal, entry)
    rotateJournal(project.journal)
    if (managed) {
      if (!fs.existsSync(dir + "/docs/CHANGELOG.md")) write(dir + "/docs/CHANGELOG.md", "# Changelog (written automatically after every piece of work)\n\n")
      append(dir + "/docs/CHANGELOG.md", entry + "\n")
    }
    commitMsg = oneLine(s.request, 60) || "Update"
    touchMemory(); touchProject()
    s.request = ""
  }

  // The local model sometimes stops after saying what it will do ("let me check...") or right after a
  // compaction. If it clearly stopped halfway, nudge it once or twice to carry on.
  function wantsNudge(s) {
    if (!s.request || s.aborted || (s.child || isHelperAgent(s.agent))) return ""
    if ((s.nudges || 0) >= 3) return ""
    if (s.thoughtTooLong) return "long"
    const last = (s.lastText || "").trim()
    if (/[?？]\s*$/.test(last)) return ""                         // it asked the user something
    const open = (s.todos || []).some((t) => t.status === "pending" || t.status === "in_progress")
    const announced = last.length > 0 && last.length < 900 &&
      /\b(let me(?! know)|i'll(?! be| happily| gladly)|i will(?! be)|i'm going to|i am going to|now i|next,? i|first,? i)\b[^.!?\n]*[.:…]?\s*$/i.test(last.slice(-300))
    const afterCompaction = s.compactedRun && !s.toolsSinceCompact
    if (open) return "unfinished to-do items"
    if (announced) return "stopped after announcing the next step"
    if (afterCompaction && !s.nudgedCompaction) { s.nudgedCompaction = true; return "stopped right after compaction" }
    return ""
  }
  async function nudge(id, why, kind) {
    const s = S(id)
    s.nudges = (s.nudges || 0) + 1
    s.ignoreNext = true
    s.nudgePending = true
    s.toolsSinceCompact = 0
    log(`nudge ${s.nudges} (${why})`)
    await ctx.client.session.promptAsync({
      path: { id },
      body: { parts: [{ type: "text", text: kind === "long"
        ? "Your thinking got too long and was cut off. Don't plan everything at once. Write a todo list of at most 8 short items right now, then do the first item immediately. Hand big or file-heavy parts to your helpers (builder / researcher). Keep your thinking short from now on."
        : "If I only asked you to look, check, review, explain or report, and you have already given that answer, STOP now - do not start changing or fixing anything. Otherwise carry on: do the next step now, don't announce what you will do, just do it. Stop only when everything I asked for is finished and checked (then say so in a few words), or if you truly need an answer from me." }] },
    })
  }

  function saveHandoff(text) {
    if (!text || text.trim().length < 40) return
    write(project.handoff, `Saved automatically ${stamp()} when a long chat was compacted. (Written by the AI from memory of the chat: anything not marked as checked may be wrong.)\n\n${text.trim()}\n`)
    log(`hand-off note saved (${text.length} chars)`)
    touchMemory()
  }

  return {
    config: safe("config", async (cfg) => {
      for (const [name, a] of Object.entries((cfg && cfg.agent) || {})) if (a && a.mode) agentModes[name] = a.mode
    }),

    "chat.message": safe("chat.message", async (input, output) => {
      const s = S(input.sessionID)
      if (input.agent) s.agent = input.agent
      if (s.child === undefined) {                       // a helper's chat has a parent chat
        try {
          const r = await ctx.client.session.get({ path: { id: input.sessionID } })
          s.child = !!(r && r.data && r.data.parentID)
        } catch { s.child = false }
      }
      if (s.ignoreNext) { s.ignoreNext = false; s.nudgePending = false; return }              // our own "carry on" nudge
      s.nudges = 0; s.aborted = false; s.compactedRun = false; s.nudgedCompaction = false; s.toolsSinceCompact = 0
      s.todos = []; s.lastText = ""; s.thoughtTooLong = false
      const text = (output.parts || [])
        .filter((x) => x && x.type === "text" && !x.synthetic && x.text)
        .map((x) => x.text).join("\n").trim()
      if (text) s.request = text
      if (text && text.length >= 500 && !s.child && !isHelperAgent(s.agent)) {
        write(project.request, `Saved ${stamp()}\n\n${text}\n`)
        s.snapshot = ""                                  // rebuild memory so it includes the request
      }
    }),

    "experimental.chat.system.transform": safe("system.transform", async (input, output) => {
      const id = input.sessionID
      if (!id || !sessions.has(id)) return            // title/summary side-calls: no memory needed
      const s = S(id)
      if (s.compacting) return                         // keep compaction requests small
      // Build once per chat and reuse it unchanged, so the model server's prompt cache stays valid
      // (re-reading memory every turn would force the whole chat to be re-processed each time).
      if (!s.snapshot) s.snapshot = (s.child || isHelperAgent(s.agent)) ? helperSnapshot(project) : mainSnapshot(project)
      output.system.push(s.snapshot)
    }),

    "experimental.chat.messages.transform": safe("messages.transform", async (_input, output) => {
      if (!output || !Array.isArray(output.messages)) return
      const n = shrinkMessages(output.messages)
      if (n) log(`chat was getting too big for the model: shrank ${n} older tool result(s) for this request`)
    }),

    "tool.execute.after": safe("tool.execute.after", async (input, output) => {
      if (output && typeof output.output === "string" && output.output.length > MAX_ONE_TOOL_OUTPUT) {
        output.output = output.output.slice(0, MAX_ONE_TOOL_OUTPUT) +
          "\n...[output cut to protect the chat's memory - ask for a smaller part (a line range, a narrower search)]"
      }
      if (input.sessionID && sessions.has(input.sessionID)) {
        const s = S(input.sessionID)
        s.toolsSinceCompact = (s.toolsSinceCompact || 0) + 1
        s.toolsTotal = (s.toolsTotal || 0) + 1
      }
      if (input.tool === "task" && input.args && input.args.subagent_type) helpersUsed.push(String(input.args.subagent_type))
      if (!EDIT_TOOLS.has(input.tool)) return
      const a = input.args || {}
      const f = a.filePath || a.file_path || a.path || a.file
      if (!f || typeof f !== "string") return
      const abs = normDir(path.isAbsolute(f) ? f : path.join(dir, f))
      if (abs.toLowerCase().startsWith(normDir(MEM).toLowerCase())) { touchMemory(); return }   // memory edits are not "work"
      if (!/\/\.git\//.test(abs)) touchProject()
      const rel = path.relative(normDir(dir), abs).replace(/\\/g, "/")
      changedFiles.add(rel && !rel.startsWith("..") ? rel : win(abs))
    }),

    "experimental.text.complete": safe("text.complete", async (input, output) => {
      const s = S(input.sessionID)
      if (s.compacting) { s.summary = output.text; return }
      if (output.text && output.text.trim()) s.lastText = output.text
    }),

    "experimental.session.compacting": safe("compacting", async (input, output) => {
      const s = S(input.sessionID)
      s.compacting = true
      s.summary = ""
      output.context.push(rulesFile("compaction.md"))
    }),

    event: safe("event", async ({ event }) => {
      const t = event && event.type
      const id = event && event.properties && (event.properties.sessionID || (event.properties.info && (event.properties.info.sessionID || event.properties.info.id)))
      if (!id) return
      if (process.env.MEMORY_DEBUG_EVENTS && /error|message\.updated/.test(t)) log("EVENT " + t + " " + JSON.stringify(event.properties).slice(0, 1200))
      if (t === "session.compacted") {
        const s = S(id)
        if (!(s.child || isHelperAgent(s.agent))) {
          let summary = s.summary
          if (!summary) summary = await findSummary(ctx, id)
          if ((s.toolsTotal || 0) < 3 && fs.existsSync(project.handoff)) log("compaction in a chat that had done no real work - kept the previous hand-off note")
          else saveHandoff(summary)
        }
        s.compacting = false
        s.summary = ""
        s.snapshot = ""                                // reload memory after compaction
        s.compactedRun = true
        s.toolsSinceCompact = 0
        return
      }
      if (t === "message.updated") {                   // an assistant message that ended with an error
        const info = event.properties.info || {}
        if (info.role === "assistant" && info.finish === "length" && info.time && info.time.completed && !S(id).thoughtTooLong) {
          S(id).thoughtTooLong = true; log("model ran out of output while thinking")
        }
        if (info.role === "assistant" && info.error) {
          const err = JSON.stringify(info.error)
          if (/abort/i.test(err)) S(id).aborted = true
          if (/OutputLength/i.test(err) && !S(id).thoughtTooLong) { S(id).thoughtTooLong = true; log("model ran out of output while thinking") }
        }
        return
      }
      if (t === "todo.updated") { S(id).todos = event.properties.todos || []; return }
      if (t === "session.error") {
        const err = JSON.stringify(event.properties.error || "")
        if (/abort/i.test(err)) S(id).aborted = true
        if (/OutputLength/i.test(err)) { S(id).thoughtTooLong = true; log("model ran out of output while thinking") }
        return
      }
      const idle = t === "session.idle" ||
        (t === "session.status" && event.properties.status && event.properties.status.type === "idle")
      if (idle && sessions.has(id)) {
        const s = S(id)
        if (s.nudgePending || s.idleBusy) return          // Kilo reports each idle moment twice
        s.idleBusy = true
        try {
          const why = wantsNudge(s)
          if (why) {
            const kind = why === "long" ? "long" : ""
            if (kind) s.thoughtTooLong = false
            try { await nudge(id, why === "long" ? "ran out of output while thinking" : why, kind); return } catch (e) { s.nudgePending = false; s.ignoreNext = false; log("nudge failed: " + e) }
          }
          writeJournal(id)
        } finally { s.idleBusy = false }
      }
    }),
  }
}

// After compaction, fetch the summary text from Kilo itself if the text hook did not catch it.
async function findSummary(ctx, id) {
  try {
    const r = await ctx.client.session.messages({ path: { id } })
    const msgs = (r && (r.data || r)) || []
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i]
      if (m.info && m.info.role === "assistant" && m.info.summary) {
        return (m.parts || []).filter((x) => x.type === "text").map((x) => x.text).join("\n")
      }
    }
  } catch (e) { log("could not read compaction summary: " + e) }
  return ""
}

export default { id: "memory-system", server }
