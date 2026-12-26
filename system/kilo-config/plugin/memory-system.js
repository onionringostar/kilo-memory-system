// =====================================================================================
//  Memory System for Kilo  (version 2: coordinator edition)
//  Gives Kilo a permanent memory, a persistent task list and a coordinator that runs a
//  small team of helpers, so you only ever talk to one chat.
//
//  You never need to edit this file. Your memory lives in plain text files here:
//      <Memory System folder>\memory\
//  (open them in Notepad any time - the AI reads them automatically).
//
//  What this plugin does, automatically, in the background:
//   1. At the start of every chat it loads a SHORT summary of your memory (who you are, this
//      project, open tasks, recent decisions and lessons) so the AI never starts blank.
//   2. It gives the AI two tools: "tasks" (a task list that survives closing the chat,
//      compaction and switching models) and "memory" (save / forget / show memory).
//   3. Every helper report is saved to the project's reports folder, and every reply gets a
//      short journal entry. Nothing depends on the AI remembering to write things down.
//   4. When a chat gets long and Kilo squeezes it, the summary is saved and the AI carries on.
//   5. Optional: a private GitHub backup of the memory folder only (never your projects).
//   6. Keeps work fast: a "page_check" tool that opens a web page in a hidden browser and always
//      closes it, blocks starting/killing browsers any other way, keeps helper reports and the
//      chat summaries short, and stops duplicate tasks.
// =====================================================================================
import fs from "node:fs"
import path from "node:path"
import os from "node:os"
import crypto from "node:crypto"
import { execFile } from "node:child_process"

const HOME = (process.env.MEMORY_SYSTEM_HOME || "F:/Projects/Memory System").replace(/\\/g, "/")
const MEM = HOME + "/memory"
const PROJECTS = MEM + "/projects"
const SETTINGS = HOME + "/settings"
const LOG = HOME + "/system/plugin-log.txt"
const PAGE_CHECK = HOME + "/system/tools/page-check.mjs"

// How much of each memory file goes into the AI's instructions (characters).
const LIMIT = { about: 1800, project: 2800, handoff: 1800, journal: 800, entries: 2, lines: 6, helperProject: 1200, request: 5000 }

// Who is who. The coordinator and solo agents talk to you; the rest are helpers.
const HELPERS = new Set(["researcher", "builder", "checker", "general", "explore", "scout"])
const DOC_FILE_RE = /\.(md|txt)$/i
// A builder that has changed no file after this many tool calls is reminded to start; from NO_CHANGE_BLOCK on,
// its reading tools are refused until it writes or edits a file (Qwen ignored "write first" in its brief).
const NO_CHANGE_FIRST = 12, NO_CHANGE_BLOCK = 18, NO_CHANGE_LAST = 28
// A builder that has changed something and then only looks things up again (typical after its chat was summarised)
// is reminded every STALL_EVERY look-ups. Running a build or test counts as progress, not as looking.
const STALL_EVERY = 25
const READ_TOOLS = new Set(["read", "grep", "glob", "list", "codesearch"])
const READ_ONLY_CMD_RE = /^\s*(?:cmd(?:\.exe)?\s+\/c\s+)?["']?(?:Get-Content|gc|cat|type|more|Get-ChildItem|gci|dir|ls|Select-String|sls|findstr|grep|rg|Get-Item|Test-Path|where(?:\.exe)?|Get-Command|Format-Hex|Compare-Object|Measure-Object|Write-Host\s+["']?=+|echo\s+["']?=+|\$\w+\s*=\s*["'][^"']*["']\s*;\s*(?:Get-Content|Select-String|Get-ChildItem|Test-Path))\b/i
// Shell commands that (also) write files: listed among a helper's recorded facts, because no edit tool saw them.
const SHELL_WRITE_RE = /\b(?:Set-Content|Add-Content|Out-File|WriteAll(?:Text|Lines|Bytes)|Move-Item|Copy-Item|Rename-Item|Remove-Item|New-Item)\b/i
const EDIT_TOOLS = new Set(["edit", "write", "patch", "multiedit", "apply_patch", "notebook_edit"])

// Git Bash writes F:\x as /f/x and the temp folder as /tmp. Kilo's file tools take that for a folder "f" on the current
// drive: the file lands in F:\f\x, the tool says "Wrote file successfully", and the model then hunts for it.
function realPath(p) {
  if (process.platform !== "win32" || typeof p !== "string") return p
  const m = p.match(/^\/(?:(?:cygdrive|mnt)\/)?([a-z])(\/.*)?$/i) || p.match(/^\/([a-z]):([\\/].*)?$/i)
  if (m && fs.existsSync(m[1] + ":/")) return m[1].toUpperCase() + ":" + (m[2] || "/")
  return /^\/tmp(?=\/|$)/.test(p) ? os.tmpdir().replace(/\\/g, "/") + p.slice(4) : p
}
function realPaths(tool, a) {
  if (!READ_TOOLS.has(tool) && !EDIT_TOOLS.has(tool) && tool !== "bash") return ""
  let was = ""
  const fix = (k, f) => { if (typeof a[k] === "string") { const x = f(a[k]); if (x !== a[k]) { was = was || a[k]; a[k] = x } } }
  for (const k of ["filePath", "file_path", "path", "file", "workdir"]) fix(k, realPath)
  if (tool === "glob") fix("pattern", realPath)
  if (tool === "apply_patch" || tool === "patch") for (const k of ["patchText", "patch"])
    fix(k, (x) => x.replace(/^(\*\*\* (?:(?:Add|Update|Delete) File|Move to): )(\/[^\r\n]*)/gm, (_, head, p) => head + realPath(p)))
  return was
}
// Finding out WHY something fails is mostly looking: such a builder is never refused a look-up (seen: six refusals in one
// crash hunt, after which it wrote a notes file with an early wrong guess just to get past the rule).
const DIAGNOSE_RE = /\b(?:crash\w*|diagnos\w*|root[ -]cause|hypothes[ie]s|investigat\w*|debug(?:ging)? (?:the|a|this|why)|reproduc\w*|find (?:out )?(?:the |out )?(?:real |actual |exact )?(?:cause|reason|why)|(?:confirm|prove) the (?:\w+[ -]){0,2}cause|unknown cause|why (?:it|the|this|does|is)\b[^.\n]{0,50}\b(?:fail|crash|break|stop|hang|freez|wrong|empty|slow|miss)\w*)/i
// Kilo stops a command after 2 minutes unless the model asks for more, and a stopped build usually starts again from
// zero. Work that is known to take long gets half an hour when the model gave no limit of its own.
const LONG_CMD_MS = 30 * 60 * 1000, MAX_CMD_MS = 2 * 60 * 60 * 1000
const LONG_CMD_RE = /(?:^|[\s;&|"'\\/(])(?:[\w.-]*(?:build|compile|rebuild)[\w.-]*\.(?:bat|cmd|ps1|sh|py|m?js)|(?:ms|x)build(?:\.exe)?|cmake(?:\.exe)?|ninja|n?make|gradlew?(?:\.bat)?|mvnw?|(?:cargo|go|dotnet|swift|zig) (?:build|test|install|publish|restore)|(?:npm|pnpm|yarn|bun) (?:ci|i|install|add|test|(?:run )?build)|pip3? (?:install|download|wheel)|uv (?:sync|pip)|conda (?:install|create|env)|(?:winget|choco|scoop|vcpkg|nuget)(?:\.exe)? (?:install|upgrade|restore)|pytest|ctest|docker (?:build|pull)|git clone)(?=$|[\s;&|"')])/i
const KILLED_RE = /(?:exceed(?:ed|ing)|after) (?:the )?time ?out(?: of)?\s*(\d+)?|timed out after\s*(\d+)?/i
// Kilo's own words when ending a command went wrong: they say nothing about the time limit, which is what happened.
const KILL_FAILED_RE = /^Unknown: ChildProcess\.kill\b/
// A search through a whole drive takes many minutes and gigabytes: more time is not the answer, a smaller place is.
const DRIVE = `["']?(?:/|/(?:(?:mnt|cygdrive)/)?[a-z]/?|[a-z]:[\\\\/]*)["']?(?=\\s|$)`
const DRIVE_SEARCH_RE = new RegExp(`^\\s*(?:find\\s+(?:-[HLP]\\s+)*${DRIVE}|(?:get-childitem|gci|dir|ls)\\b(?=.*\\s(?:-r(?:ecurse)?|-[a-z]*R[a-z]*|/s)\\b).*\\s${DRIVE}|where(?:\\.exe)?\\s+/r\\s+${DRIVE}|(?:grep|rg)\\s.*\\s${DRIVE}\\s*$)`, "i")
const searchesDrive = (cmd) => String(cmd || "").split(/[;\n|&]/).some((c) => DRIVE_SEARCH_RE.test(c.replace(/\s\d?>+\s*\S+/g, " ")))
const NOTES_MAX = 9000          // characters of a running helper's own notes that are kept for its successor
const MAX_ATTEMPTS = 3         // a task may be started 3 times (first try + 2 retries), then it is blocked
const CHECKED_JOB_SIZE = 3      // jobs with this many tasks or more: a builder's work needs a checker PASS before "done"
const NO_EDIT_RE = /NO EDIT TOOL|no (edit|write|edit\/write) tools? (existed|available|was available)|without (an |the )?edit tool/i
// Words in a helper's report that mean "something is not really right" (found 2026-12-17: a builder called
// a visible fault "by design", the checker repeated "documented as by-design", and the coordinator marked
// it done). Excuses turn a checker PASS into "not checked"; the rest are warnings.
const EXCUSE_RE = /\bby[ -]design\b|\bdocumented as\b|\b(?:is|are|was) intended\b|\bintentional(?:ly)?\b|\bacceptable (?:overlap|gap|limitation|approximation)/i
const WARN_RE = /\bby[ -]design\b|\bdocumented as\b|\bintentional(?:ly)?\b|\bnot (?:yet )?(?:checked|verified|tested|run)\b|\bskipped\b|\bexcluded\b|\bapproximat(?:e|ed|ion)\b|\bfake\b|\bplaceholder\b|\bstub(?:bed)?\b|\bworkaround\b|\bsimplified\b|\bno longer (?:touch|reach|mesh|connect)\w*|\bmaximum steps\b|\bran out of steps\b|\bassum(?:e|ed|ption)\b|\buncertain\b|\bcould not\b|\bdid not (?:check|run|test|verify)\b/gi
// "It can't be built/ported/installed" used as the reason to do something else instead. Seen: a helper wrote "unlikely to
// build", the coordinator briefed "cannot build, make a new one", nobody ever tried, and the user was told it as a fact.
const CANT_RE = /\b(?:can(?:no|')?t|can not|won'?t|will not|wouldn'?t|would not|couldn'?t|could not|unable to|impossible to|not possible to|no way to|not feasible to|infeasible to)\b[^.\n;]{0,40}\b(?:build|built|compil\w*|port(?:ed)?|convert\w*|install\w*|extract\w*|reus\w*|be (?:done|made|fixed|(?:used|run)(?! (?:while|when|by|until|before|after|without|offline|twice|as (?!is|it|they)))))\b|\b(?:is|are|was) (?:impossible|not possible|infeasible|unbuildable)\b/i
// (Only words that give up on the thing itself: "won't install on Windows 10, replace the hard-coded path" is an ordinary bug.)
const INSTEAD_RE = /\b(?:instead|remak\w*|rewrit\w*|re-?implement\w*|re-?creat\w*|from scratch|replacement\w*|alternative\w*|substitut\w*|stub\w*|mock\w*|(?:replac(?:e|ing)|skip(?:ping)?|drop(?:ping)?|leave|leaving) (?:it|this|that|them)\b|(?:write|build|make|create|use) (?:a|an|our own|your own) (?:\w+ ){0,2}(?:new|other|own|simple\w*|different))\b/i
const UNSURE_RE = /\b(?:if|when|unless|whether|in case|should)\b[^.\n;]{0,60}$/i          // "if it can't be built, ..." is a plan, not a claim
const MAX_CANT_REFUSALS = 2     // per chat; after that the brief goes out with an order to try first (never a dead end)
// The rule above only knows some words. Seen a day later: "the engine is too old - remake, don't port it", and again nobody had
// tried. So before what is already in the folder gets REPLACED, a helper must really have built or run it. The recorded
// commands decide whether that happened. (Looking up a version, installing a tool or only checking the syntax is no try.)
// Work that keeps what is there (a feature, a fix, a new page) is never refused: see RUN_ONCE.
const REAL_TRY_RE = /(?:^|[\s;&|"'\\/(])(?:(?:ms|x)build|devenv|cl|clang(?:\+\+|-cl)?|gcc|g\+\+|csc|vbc|javac|rustc|tsc|cmake|ninja|n?make|gradlew?|mvnw?|ant|scons|meson)(?:\.(?:exe|com|bat|cmd))?["']?(?:\s|$)|\b(?:cargo|go|dotnet|swift|zig|flutter) (?:build|run|test|publish)\b|\b(?:npm|pnpm|yarn|bun) (?:start|test|run|dev|build)\b|\bpytest\b|\bpython[\d.]*(?:\.exe)?["']? -m (?!pip\b|py_compile\b|venv\b)\w|\.{1,2}[\\/][^\s"';|&<>]*\.exe\b|\b(?:python[\d.]*|py|node|deno|bun|ruby|php|perl|lua|java|pwsh|powershell)(?:\.exe)?["']?\s[^|;&\n]*[\w)-]\.(?:py|[cm]?[jt]s|rb|php|pl|lua|jar|ps1)\b|^\s*(?:cmd(?:\.exe)? \/c\s+|Start-Process\s+(?:-FilePath\s+)?|call\s+|&\s*)?["']?(?:\.{1,2}[\\/]|[a-z]:[\\/])?[^\s"';|&<>]*\.(?:bat|cmd|ps1|sh)\b/i
const NO_TRY_RE = /(?:^|\s)(?:--?version|-V|--help|\/\?)(?:\s|$)|\bpy_compile\b|\bvcvars\w*|\bVsDevCmd\b|\bnode\s+(?:--check|-c)\b|\b(?:winget|choco|scoop|pip3?|vcpkg)\s+(?:install|list|search|show|download)\b/i
const NOT_STARTED_RE = /is not recognized as|command not found|CommandNotFoundException|cannot find the (?:path|file) specified|No such file or directory|MSB1009/i
// Words that replace the whole thing, not a part of it ("rewrite the intro" and "replace the old logo" are ordinary work).
const REMAKE_RE = new RegExp(["\\bremak(?:e|ing)\\b",
  "\\b(?:rewrit(?:e|ing)|re-?implement(?:ing)?|re-?creat(?:e|ing)|replac(?:e|ing)) (?:everything|(?:the|this|their|your|my|all) (?:[\\w-]+ ){0,3}THING)\\b",
  "\\b(?:rewrit(?:e|ing)|re-?implement(?:ing)?) it\\b",
  "\\b(?:write|build|make|create|writing|building|making|creating) (?:a|an|our own|your own) (?:[\\w-]+ ){0,3}replacement\\b",
  "\\b(?:a|an|one|our own|your own) (?:[\\w-]+ ){0,2}new (?:[\\w-]+ ){0,4}(?:program|app|application|website|engine|implementation|code ?base)\\b", "\\bnew (?:[\\w-]+ ){0,3}THING\\b[^.\\n]{0,60}\\bfrom scratch\\b",
].join("|").replace(/THING/g, "(?:program|app|application|project|site|website|system|tool|engine|code|code ?base|source|software|version|server|client|implementation|script|thing|one)"), "i")
const NOT_REPLACE_RE = /\b(?:not|never|don'?t|without|avoid|rather than|instead of|no need to)\b[^.;:,\n]{0,30}$/i
const MAY_RE = /\b(?:may|might|can|could|if|allowed|free to|either|optional\w*)\b/i
const TRY_FIRST_RE = /\bTRY FIRST\s*[:\-\u2013\u2014]/
// Did the run fail? The exit code is lost behind a pipe, so the output counts too.
const RUN_FAILED_RE = /\berror\s*[A-Z]{0,6}\d*\s*:|\bfatal error\b|Traceback \(most recent|\bBUILD FAILED\b|\bunhandled exception\b|\b[1-9]\d* (?:errors?|failed|failures?)\b/i
// Shell commands that repair something (a copy, a new folder or a log file repairs nothing).
const REPAIR_RE = /\b(?:Set-Content|Add-Content|WriteAll(?:Text|Lines|Bytes))\b|\bsed\s+-i|\bgit apply\b|\/upgrade\b|\bvcupgrade\b|\b(?:convert|migrate|upgrade)\b|\b(?:winget|choco|scoop|pip3?|npm|pnpm|yarn|vcpkg|dotnet add|nuget)\s+(?:install|add|i|package|restore)\b/i
const MAX_TRY_REFUSALS = 2
const TRY_ORDER = "[Memory System: nobody has really tried what is already in this folder. Do that first, on a copy: find or install the tools, then build or run it. " +
  "The first error is where the work starts, whatever the text above says about stopping early: repair it (add the missing settings, files or libraries, update what is out of date, correct the code) and run it again. " +
  "Stop when it works, or when you can say what is left after real repairs: how many parts build or run, how many don't, and which kinds of errors remain. Report the exact commands and errors."
const RUN_ONCE = "[Memory System: no helper has built, run or opened what is already in this folder yet. Do that once before you change it, so you know what worked before. If it already fails, give the exact error in your report.]"
// One helper gets at most this many not-yet-built tasks when the job is big. "Big" is measured, not judged by the model:
// it called a 3,600-file project "small" and gave one builder all seven goals. Small existing projects may be batched
// (that halved the time in the benchmark).
// A handful of tasks from a short request (a script, a page, a few fixes) is not cut up: one line asks for one at a time.
const MAX_BATCH = 3, BIG_FILES = 200, MAX_BATCH_REFUSALS = 2, SHORT_REQUEST = 1200
const CHECKER_NOTE = "[Memory System - for the checker]"
const TASK_RESULT_MAX = 4000   // characters of a helper's report the coordinator sees (the full report is saved)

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
function readJson(p, d) { try { return JSON.parse(read(p) || "") } catch { return d } }
function stamp() {
  const d = new Date(), z = (n) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`
}
function today() { return stamp().slice(0, 10) }
function win(p) { return process.platform === "win32" ? p.replace(/\//g, "\\") : p }
function clip(s, n, file) {
  s = (s || "").trim()
  if (s.length <= n) return s
  return s.slice(0, n) + `\n...(shortened - the full text is in ${win(file)})`
}
function clipMiddle(s, n) {
  s = String(s || "")
  return s.length <= n ? s : s.slice(0, Math.floor(n * 0.7)) + " ... " + s.slice(-Math.floor(n * 0.3))
}
function oneLine(s, n) {
  s = (s || "").replace(/\s+/g, " ").trim()
  return s.length > n ? s.slice(0, n) + "..." : s
}
function lastLines(s, n) {
  return (s || "").split("\n").filter((l) => /^\s*-\s/.test(l)).slice(-n).join("\n")
}
function safe(name, fn) {
  return async (...args) => {
    try { return await fn(...args) } catch (e) { log(`${name} failed: ${e && e.stack ? e.stack : e}`) }
  }
}
// Things that look like passwords or keys never go into memory or a backup.
const SECRET_RE = /(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(password|passwd|api[_-]?key|secret|token)\s*[:=]\s*\S{6,})/i
function looksSecret(s) { return SECRET_RE.test(s || "") }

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
  const reg = readJson(REGISTRY, {})
  const key = isGeneralDir(dir) ? "(general)" : normDir(dir).toLowerCase()
  if (reg[key]) return ensureProject(reg[key], dir, key)
  const old = key === "(general)" ? null : movedFrom(reg, key, dir)
  if (old) {
    reg[key] = reg[old]
    delete reg[old]
    write(REGISTRY, JSON.stringify(reg, null, 2))
    const mp = ensureProject(reg[key], dir, key)
    const mem = read(mp.memory)
    if (/^Folder: .*$/m.test(mem)) write(mp.memory, mem.replace(/^Folder: .*$/m, () => "Folder: " + mp.dir))
    log(`project folder was moved: ${old} -> ${key}, kept its memory`)
    return mp
  }
  let slug = key === "(general)" ? "general"
    : (path.basename(normDir(dir)).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "project")
  const taken = new Set(Object.values(reg))
  if (taken.has(slug)) slug += "-" + crypto.createHash("sha1").update(key).digest("hex").slice(0, 4)
  reg[key] = slug
  write(REGISTRY, JSON.stringify(reg, null, 2))
  const np = ensureProject(slug, dir, key)
  np.isNew = true
  return np
}
// A project folder that was moved keeps its memory: same folder name, the old place is gone, and there are
// already files in the new place (so a brand-new empty project never inherits the memory of a deleted one).
function movedFrom(reg, key, dir) {
  const base = path.posix.basename(key)
  const gone = Object.keys(reg).filter((k) => k !== "(general)" && path.posix.basename(k) === base && !fs.existsSync(k))
  if (gone.length !== 1) return null
  // a whole drive that is not connected says nothing about its folders
  const drive = gone[0].match(/^[a-z]:/)
  if (drive && !fs.existsSync(drive[0] + "/")) return null
  try { return fs.readdirSync(normDir(dir)).length ? gone[0] : null } catch { return null }
}
function ensureProject(slug, dir, key) {
  const folder = PROJECTS + "/" + slug
  const p = {
    slug, folder, dir: key === "(general)" ? "(no project folder - general chats)" : win(normDir(dir)),
    name: key === "(general)" ? "General chats" : path.basename(normDir(dir)),
    memory: folder + "/memory.md", decisions: folder + "/decisions.md", lessons: folder + "/lessons.md",
    tasks: folder + "/tasks.json", tasksView: folder + "/tasks.md", reports: folder + "/reports",
    journal: folder + "/journal.md", handoff: folder + "/handoff.md", request: folder + "/current-request.md",
  }
  if (!fs.existsSync(p.memory)) {
    const tpl = read(HOME + "/system/templates/project-memory.md") ||
      "# Project memory: {{NAME}}\nFolder: {{FOLDER}}\n\n## Goal\n\n## Current status\n\n## Next steps\n\n## Facts\n"
    write(p.memory, tpl.replace(/{{NAME}}/g, p.name).replace(/{{FOLDER}}/g, p.dir).replace(/{{DATE}}/g, stamp()))
    log(`new project memory created: ${p.memory}`)
  }
  return p
}
function lastJournalEntries(file, n) {
  const parts = read(file).split(/\n(?=### )/).filter((x) => x.startsWith("### "))
  return parts.slice(-n).join("\n").trim()
}
function rotate(file, max) {
  const s = read(file)
  if (s.length < max) return
  const cut = s.indexOf("\n### ", Math.floor(s.length / 2))
  if (cut < 0) return
  append(file.replace(/\.md$/, `-archive.md`), s.slice(0, cut + 1))
  write(file, s.slice(0, s.indexOf("\n") + 1) + "(older entries moved to the -archive file)\n" + s.slice(cut + 1))
}

// ------------------------------------------------------------------ the task list (survives everything)
// tasks.json is the source of truth; tasks.md is the same list for you to read in Notepad.
// Models sometimes send a task as an object or as JSON text ('{"text": "...", "status": "todo"}'): keep only the words.
function itemText(x) {
  let v = x
  if (typeof v === "string" && /^\s*\{/.test(v)) { try { v = JSON.parse(v) } catch { return v.trim() } }
  if (v && typeof v === "object") v = v.text || v.task || v.title || v.content || v.description || JSON.stringify(v)
  return String(v == null ? "" : v).trim()
}
function loadTasks(p) {
  const t = readJson(p.tasks, null) || { next: 1, request: "", requestAt: "", items: [] }
  for (const i of t.items || (t.items = [])) i.text = itemText(i.text)
  return t
}
function saveTasks(p, t) {
  write(p.tasks, JSON.stringify(t, null, 2))
  write(p.tasksView, renderTasks(p, t, true) + "\n")
}
const MARK = { todo: "[ ]", doing: "[~]", done: "[x]", blocked: "[!]" }
function renderTasks(p, t, full, brief) {
  const open = t.items.filter((i) => i.status !== "done")
  const done = t.items.filter((i) => i.status === "done")
  const line = (i) => `- ${MARK[i.status] || "[ ]"} T${i.id} ${i.text}${i.note ? `  -- ${i.note}` : ""}${i.attempts > 1 ? ` (try ${i.attempts}/${MAX_ATTEMPTS})` : ""}`
  const out = [`# Task list: ${p.name}`, "(written automatically - [ ] to do, [~] in progress, [x] done, [!] blocked)", ""]
  if (t.request && !brief) out.push(`## The user's request (${t.requestAt}), word for word`, clip(t.request, full ? 20000 : LIMIT.request, p.tasksView), "")
  out.push("## Open", open.length ? open.map(line).join("\n") : "(nothing open)", "")
  if (full) out.push("## Done", done.length ? done.map(line).join("\n") : "(none yet)")
  else if (done.length) out.push(`## Done: ${done.length} task(s) - last: ${done.slice(-3).map((i) => "T" + i.id + " " + oneLine(i.text, 60)).join("; ")}`)
  return out.join("\n").trim()
}
// How big a project folder is; stops counting as soon as it is clearly big.
function projectSize(dir) {
  let files = 0, code = false
  const todo = [dir]
  while (todo.length && files <= BIG_FILES) {
    const d = todo.shift()
    let list = []
    try { list = fs.readdirSync(d, { withFileTypes: true }) } catch {}
    for (const e of list) {
      if (e.isDirectory()) { if (!/^(\.git|node_modules|dist|build|out|bin|obj|\.venv|venv|__pycache__)$/i.test(e.name)) todo.push(d + "/" + e.name) }
      else { files++; if (/\.(?:[cm]?[jt]sx?|py|c|cc|cpp|h|hpp|cs|java|kt|go|rs|rb|php|lua|swift|dart|vue|svelte|html?|css|ps1|sh|bat|vb|pas|gd|sql)$/i.test(e.name)) code = true }
    }
  }
  return { files, code }
}
// Was anything but notes written in this folder since then, by whatever means? (In a very big folder: "yes", so nobody is bothered.)
function changedSince(dir, when) {
  const todo = [dir]
  for (let seen = 0; todo.length;) {
    const d = todo.shift()
    let list = []
    try { list = fs.readdirSync(d, { withFileTypes: true }) } catch {}
    for (const e of list) {
      if (++seen > 5000) return true
      if (e.isDirectory()) { if (!/^(\.git|node_modules|__pycache__|\.venv|venv)$/i.test(e.name)) todo.push(d + "/" + e.name) }
      else if (!DOC_FILE_RE.test(e.name)) { try { if (fs.statSync(d + "/" + e.name).mtimeMs > when) return true } catch {} }
    }
  }
  return false
}
// Parts of the user's request that no task mentions. (Seen: only the seven numbered goals became tasks, and "use the
// models and animations in Models" was lost.) Plain word matching, so it can list a line too many: the model decides.
const ASKS_RE = /\b(?:must|should|shall|need\w*|want\w*|make|making|use|using|add|include|keep|build|write|put|list|show|allow|support|create|save|only|never|don'?t|do not|no|without|every|each|all|at least|at most|exactly)\b/i
const PLAIN_WORDS = new Set("about after also and any are because been before being below but can could does done each else enough every everything exactly for from given goals have here into its just like made make making more must need never not one only other our own put see should some such than that the their them then there these they thing things this those use used using very want was were what when where which while will with without work works would you your".split(" "))
function wishWords(x) {
  return new Set((String(x || "").toLowerCase().match(/[a-z0-9][a-z0-9'-]{2,}/g) || []).filter((w) => !PLAIN_WORDS.has(w)).map((w) => w.replace(/(?:ing|ed|es|s)$/, "")))
}
function looseWishes(t) {
  if (!t.request || t.request.length < 200) return []
  const have = wishWords(t.items.map((i) => i.text + " " + (i.note || "")).join(" "))
  return t.request.split(/\n+|(?<=[.!?;])\s+/).map((l) => l.replace(/^[\s*>#-]*(?:\d+[.):]\s*)?/, "").trim()).filter((l) => {
    if (l.length < 20 || !ASKS_RE.test(l)) return false
    const w = [...wishWords(l)]
    return w.length >= 2 && w.filter((x) => have.has(x)).length < w.length * 0.6
  }).slice(0, 16)
}
function openTasks(p) { return loadTasks(p).items.filter((i) => i.status === "todo" || i.status === "doing") }
// "T3 Shops", "shops." and "Shops" are the same task: compare without numbers, punctuation and case.
function taskKey(s) {
  return String(s || "").toLowerCase().replace(/^\s*(t\d+|task\s*\d+|\d+)\s*[:.)\-\u2013]?\s*/, "").replace(/[^a-z0-9]+/g, " ").trim()
}

// ------------------------------------------------------------------ memory files (written by the plugin, not by hand-editing)
const SECTION = { goal: "Goal", status: "Current status", next: "Next steps", fact: "Facts" }
function setSection(file, title, text, mode) {          // mode: "replace" | "add"
  let s = read(file)
  const re = new RegExp(`(^|\\n)## ${title}[^\\n]*\\n([\\s\\S]*?)(?=\\n## |$)`)
  const m = s.match(re)
  if (!m) { s = s.trimEnd() + `\n\n## ${title}\n${text}\n`; write(file, s); return }
  let body = m[2].replace(/^\(.*\)\s*$/m, "").trim()  // drop "(not set yet)" placeholders
  if (mode === "add") {
    if (body.split("\n").some((l) => l.trim().toLowerCase() === text.trim().toLowerCase())) return
    const lines = (body ? body + "\n" : "") + text
    body = lines.split("\n").slice(-25).join("\n")       // a section never grows past 25 lines
  } else body = text
  const start = m.index + m[1].length
  write(file, s.slice(0, start) + `## ${title}\n${body}\n` + s.slice(start + m[0].length - m[1].length))
}
// Kilo's model rarely saves the goal or status by itself: after 30 hours of work the project memory still said
// "nothing done yet". The plugin fills both in from the task list, but never over something the AI or the user wrote.
const AUTO_STATUS = "(automatic, from the task list) "
function sectionBody(file, title) {
  const m = read(file).match(new RegExp(`(?:^|\\n)## ${title}[^\\n]*\\n([\\s\\S]*?)(?=\\n## |$)`))
  return m ? m[1].trim() : ""
}
function autoProjectMemory(p, t) {
  const empty = (b) => !b || /^\([^\n]*\)$/.test(b)
  if (t.request && empty(sectionBody(p.memory, SECTION.goal))) setSection(p.memory, SECTION.goal, oneLine(t.request, 400), "replace")
  const now = sectionBody(p.memory, SECTION.status)
  if (!empty(now) && !now.startsWith(AUTO_STATUS)) return
  const done = t.items.filter((i) => i.status === "done"), open = t.items.filter((i) => i.status !== "done")
  if (!done.length) return
  setSection(p.memory, SECTION.status, AUTO_STATUS + `${done.length} task(s) done, ${open.length} open. Finished last: ` +
    done.slice().sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-3).map((i) => `T${i.id} ${oneLine(i.text, 80)}`).join("; "), "replace")
}
function addLine(file, header, text, cap) {
  if (!fs.existsSync(file)) write(file, header + "\n\n")
  const s = read(file)
  const core = text.replace(/^-\s*(\[[^\]]*\]\s*)?/, "").trim().toLowerCase()
  if (s.toLowerCase().includes(core)) return false        // already known
  const lines = s.split("\n")
  const items = lines.filter((l) => /^\s*-\s/.test(l))
  if (items.length >= cap) {                              // keep the newest; move the oldest to an archive
    const drop = items.slice(0, items.length - cap + 1)
    append(file.replace(/\.md$/, "-archive.md"), drop.join("\n") + "\n")
    write(file, lines.filter((l) => !drop.includes(l)).join("\n"))
  }
  append(file, text + "\n")
  return true
}

// ------------------------------------------------------------------ GitHub backup (optional, memory folder ONLY)
// Turned on by "Set Up GitHub Backup.bat". Your memory folder goes to ONE private repository on your
// account (<you>/kilo-memory-backup). Project folders are never uploaded. Uploads are bundled: at most
// one every few minutes. Nothing is uploaded if a file looks like it contains a password or key.
const GH_FLAG = SETTINGS + "/github-backup.json"
const GH_BASE = process.env.MEMORY_GITHUB_URL_BASE || "https://github.com/"
const PUSH_DELAY = Number(process.env.MEMORY_PUSH_DELAY_MS) || 3 * 60 * 1000
const MEMORY_REPO = "kilo-memory-backup"

function run(cmd, args, cwd, timeout = 90000) {
  return new Promise((resolve) => {
    try {
      const shell = /\.(cmd|bat)$/i.test(cmd)          // .cmd/.bat files need a shell on Windows
      const a = shell ? args.map((x) => (/[\s"&|<>^]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x)) : args
      execFile(shell ? `"${cmd}"` : cmd, a, { cwd, timeout, windowsHide: true, shell, maxBuffer: 4 * 1024 * 1024 }, (err, so, se) =>
        resolve({ ok: !err, out: String(so || "").trim(), err: String(se || (err && err.message) || "").trim() }))
    } catch (e) { resolve({ ok: false, out: "", err: String(e) }) }
  })
}
function ghEnabled() { const f = readJson(GH_FLAG, null); return !!(f && f.enabled) }

const tools = { checkedAt: 0, ok: false, git: "git", gh: "gh", owner: "" }
async function ghReady() {
  if (!ghEnabled()) return false
  if (Date.now() - tools.checkedAt < 5 * 60 * 1000) return tools.ok
  tools.checkedAt = Date.now(); tools.ok = false
  const local = process.env.LOCALAPPDATA || ""
  const where = {
    git: ["git", "C:/Program Files/Git/cmd/git.exe", "C:/Program Files (x86)/Git/cmd/git.exe"],
    gh: ["gh", "C:/Program Files/GitHub CLI/gh.exe", local + "/Programs/GitHub CLI/gh.exe"],
  }
  if (process.env.MEMORY_GH_PATH) where.gh = [process.env.MEMORY_GH_PATH]     // tests: never fall back to the real gh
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
async function ensureMemoryRepo() {
  const { git, gh, owner } = tools
  if (!fs.existsSync(MEM + "/.git")) {
    const r = await run(git, ["init", "-b", "main"], MEM)
    if (!r.ok) { log(`git init failed in ${MEM}: ${r.err}`); return false }
  }
  for (const [k, v] of [["user.name", "Kilo Memory System"], ["user.email", "memory-system@users.noreply.github.com"]]) {
    if (!(await run(git, ["config", k], MEM)).out) await run(git, ["config", k, v], MEM)
  }
  if (!(await run(gh, ["repo", "view", `${owner}/${MEMORY_REPO}`], MEM)).ok) {
    const c = await run(gh, ["repo", "create", `${owner}/${MEMORY_REPO}`, "--private", "--description", "Private backup of my Kilo AI memory (Memory System)"], MEM)
    if (!c.ok) { log(`could not create the private GitHub repo ${MEMORY_REPO}: ${c.err}`); return false }
    log(`created private GitHub repo ${owner}/${MEMORY_REPO}`)
  }
  const url = `${GH_BASE}${owner}/${MEMORY_REPO}.git`
  const rem = await run(git, ["remote", "get-url", "origin"], MEM)
  if (!rem.ok || !rem.out) await run(git, ["remote", "add", "origin", url], MEM)
  else if (rem.out !== url) await run(git, ["remote", "set-url", "origin", url], MEM)
  if (!fs.existsSync(MEM + "/.gitignore")) write(MEM + "/.gitignore", "*-archive.md.tmp\n.env\n*.key\n*.pem\n")
  return true
}
function scanForSecrets(dir) {
  const hits = []
  const walk = (d) => {
    let list = []
    try { list = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const e of list) {
      if (e.name === ".git") continue
      const f = d + "/" + e.name
      if (e.isDirectory()) walk(f)
      else if (/\.(md|json|txt)$/i.test(e.name) && looksSecret(read(f))) hits.push(f)
    }
  }
  walk(dir)
  return hits
}
async function pushMemory(msg) {
  if (!(await ghReady())) return
  const secrets = scanForSecrets(MEM)
  if (secrets.length) { log(`backup paused: these memory files look like they contain a password or key - remove it first: ${secrets.map(win).join(", ")}`); return }
  if (!(await ensureMemoryRepo())) return
  if (!fs.existsSync(MEM + "/README.md")) write(MEM + "/README.md",
    "# My AI memory (private backup)\n\nAutomatic backup of the Memory System `memory` folder.\n\n" +
    "## Restore on a new PC\nInstall the Memory System, then in its folder run:\n\n    gh repo clone " + tools.owner + "/" + MEMORY_REPO + " memory\n")
  const { git } = tools
  await run(git, ["add", "-A"], MEM)
  const st = await run(git, ["status", "--porcelain"], MEM)
  if (st.out) {
    let c = await run(git, ["commit", "-m", msg], MEM)
    if (!c.ok && /index\.lock|another git process/i.test(c.err)) { await new Promise((r) => setTimeout(r, 3000)); c = await run(git, ["commit", "-m", msg], MEM) }
    if (!c.ok) { log(`backup: git commit failed: ${c.err}`); return }
  }
  let p = await run(git, ["push", "-u", "origin", "HEAD:main"], MEM, 120000)
  if (!p.ok && /rejected|non-fast-forward|fetch first/i.test(p.err)) {
    const pl = await run(git, ["pull", "--rebase", "origin", "main"], MEM, 120000)
    if (!pl.ok) { await run(git, ["rebase", "--abort"], MEM); log(`backup: could not merge with GitHub: ${pl.err}`); return }
    p = await run(git, ["push", "-u", "origin", "HEAD:main"], MEM, 120000)
  }
  if (!p.ok) { log(`backup: upload failed: ${oneLine(p.err, 300)}`); tools.checkedAt = 0; return }
  if (st.out) log("memory backed up to GitHub")
}
let pushTimer = null
function touchMemory() {
  if (pushTimer || !ghEnabled()) return
  pushTimer = setTimeout(async () => {
    pushTimer = null
    try { await pushMemory(`Memory update ${stamp()}`) } catch (e) { log(`backup failed: ${e}`) }
  }, PUSH_DELAY)
  if (pushTimer.unref) pushTimer.unref()
}

// ------------------------------------------------------------------ keeping every request small enough
// If a request is bigger than the model's window the model server refuses it and even compaction can't
// rescue the chat. So before every request the OLDEST tool results (file contents, command output) are
// shortened until the chat fits. Your files are untouched; the AI re-reads something if it needs it.
const CTX_FILE = SETTINGS + "/model-context.txt"
const CHARS_PER_TOKEN = 3.2            // pessimistic: code and non-English text use more tokens per character
const TOOL_DEFS_TOKENS = 7000          // tool descriptions sent with every request (estimate)
const MAX_ONE_TOOL_OUTPUT = 16000      // characters
// Helpers read 110-190k characters per run in a big project (file lists, whole .dsp/.cpp files, logs): a smaller
// cap per call keeps them under the compaction point. A file read is cut at the end (read on with an offset).
const HELPER_TOOL_OUTPUT = 10000
function windowTokens() {
  const n = parseInt((read(CTX_FILE) || "").trim(), 10)
  return n >= 8192 ? n : 65536
}
function outputReserve(w) { return Math.min(16384, Math.floor(w / 4)) }
// Kilo compacts a chat when a request reaches compaction.threshold_percent (70) of the window. A compaction
// in a helper costs minutes and loses detail, so requests are kept a little under that point.
const COMPACT_AT = 0.70
const KEEP_THINKING = 2                // the newest assistant messages keep their thinking
function requestBudgetChars(systemChars, st = {}) {
  const w = windowTokens()
  const byCompaction = Math.floor(w * (COMPACT_AT - 0.08))
  const byOutput = w - outputReserve(w)
  const fixed = st.fixedTokens || TOOL_DEFS_TOKENS + Math.ceil((systemChars || 0) / CHARS_PER_TOKEN)
  return Math.max(12000, (Math.min(byCompaction, byOutput) - fixed) * (st.charsPerToken || CHARS_PER_TOKEN))
}
// Code and logs measured 2.4-2.9 characters per token, prose 3.3 and more, so one fixed number let 14 of 22
// builder chats run into a compaction. The model server reports the real size of every request: compare the last
// one with the characters that were sent, and use this chat's own numbers from then on (any model, any tokenizer).
function calibrate(messages, st, systemChars) {
  const last = [...messages].reverse().find((m) => m && m.info && m.info.role === "assistant" && !m.info.summary && m.info.tokens && m.info.time && m.info.time.completed)
  if (!last || !st.sentChars || last.info.id === st.measured || last.info.id === st.sentAfter) return
  const k = last.info.tokens, real = (k.input || 0) + ((k.cache && k.cache.read) || 0) + ((k.cache && k.cache.write) || 0)
  st.measured = last.info.id
  if (real < 500) return
  // the first request of a chat is nearly all system prompt and tool descriptions: that part never changes
  if (!st.fixedTokens) {
    st.fixedTokens = st.sentChars < 20000 ? Math.max(1000, Math.round(real - st.sentChars / CHARS_PER_TOKEN))
      : TOOL_DEFS_TOKENS + Math.ceil((systemChars || 0) / CHARS_PER_TOKEN)
  }
  if (st.sentChars >= 20000 && real > st.fixedTokens) st.charsPerToken = Math.min(4.5, Math.max(1.8, st.sentChars / (real - st.fixedTokens)))
}
// A picture costs the model about this many tokens (measured: 972-1024 for a screenshot). Not counting them made a
// chat with screenshots look far smaller than it was: in one run 24 old screenshots were over a quarter of the chat,
// none was ever removed, and each re-read of the chat had to look at all of them again.
const PICTURE_TOKENS = 1000
const isPicture = (a) => !!a && /^image\//.test(a.mime || "")
const pictures = (p) => (p.type === "tool" ? ((p.state && p.state.attachments) || []) : p.type === "file" ? [p] : []).filter(isPicture).length
function partChars(p) {
  if (!p) return 0
  if (p.type === "file") return pictures(p) * PICTURE_TOKENS * CHARS_PER_TOKEN
  if (p.type === "text" || p.type === "reasoning") return (p.text || "").length
  if (p.type === "tool" && p.state) {
    let n = 0
    try { n += JSON.stringify(p.state.input || {}).length } catch {}
    if (p.state.status === "completed" && typeof p.state.output === "string") n += p.state.output.length
    return n + pictures(p) * PICTURE_TOKENS * CHARS_PER_TOKEN
  }
  return 0
}
// With thinking on, the model's thinking from earlier steps was the biggest part of a helper's chat
// (benchmark run 3: ~70-80k characters per helper, more than all file reads and command output together),
// and it made 3 of 5 helpers compact. When a request gets too big, old thinking is dropped first (oldest
// first, never the newest KEEP_THINKING steps), then the middle of older tool results is cut out.
//
// Both use a remembered cut point (a message) that only moves forward: everything before it stays shortened
// in every later request, and the cut moves only when the chat is over the budget, then far enough to get
// well under it (SHRINK_TO). Between moves the start of the chat stays byte-for-byte the same, so the model
// server's prompt cache stays valid. Shortening "just enough" on every request (the old way) changed an early
// part of the chat each time: in Blitzkrieg run 1, 53% of helper input was re-read uncached and those steps
// took 2.5x longer.
const SHRINK_TO = 0.6

// A write or edit that was too long for one answer arrives cut off ("JSON parsing failed") and the model
// tends to move on without the file. Say so next to the error, every time the chat is sent.
const CUT_WRITE_RE = /JSON parsing failed|Invalid input for tool (write|edit)/i
const CUT_WRITE_HINT = " [Memory System: this call was cut off because it was too long for one answer, so nothing was written. " +
  "Redo it now in smaller pieces: write the first ~100 lines, then add the rest with edits of ~100 lines.]"
function markCutWrites(messages) {
  let n = 0
  for (const m of messages) for (const p of m.parts || []) {
    if (p.type !== "tool" || !p.state || p.state.status !== "error" || typeof p.state.error !== "string") continue
    if (!CUT_WRITE_RE.test(p.state.error) || p.state.error.includes("[Memory System:")) continue
    p.state.error += CUT_WRITE_HINT
    n++
  }
  return n
}

// An edit whose old text is not in the file: often the model wrote those lines from memory, because the reading they came from
// had been shortened. Say what to do, so that it does not doubt the tools or read the whole file again.
const MISSED_EDIT_RE = /could not find oldString|oldString not found/i
const MISSED_EDIT_HINT = " [Memory System: the file and the tools are fine, your old text is not what the file says. Parts of older readings are removed " +
  "from this chat, so don't write them from memory: read just those lines again (offset and limit) and copy them exactly.]"
function markMissedEdits(messages) {
  for (const m of messages) for (const p of m.parts || []) {
    if (p.type !== "tool" || !EDIT_TOOLS.has(p.tool) || !p.state || p.state.status !== "error" || typeof p.state.error !== "string") continue
    if (MISSED_EDIT_RE.test(p.state.error) && !p.state.error.includes("[Memory System:")) p.state.error += MISSED_EDIT_HINT
  }
}

// Kilo's answer to a call that an agent's role does not allow reads like a fault in the setup ("a rule prevents you"). Models
// then tested the tool again, read the settings, or tried to do the work themselves. Say what it means and what to do next.
const RULE_RE = /user has specified a rule which prevents you/i
const RULE_READER_EDIT = " [Memory System: this is normal, nothing is broken. Your job is to look and report, not to change files. Put the change that is needed in your report.]"
function markRefusals(messages, s, helper) {
  for (const m of messages) for (const p of m.parts || []) {
    if (p.type !== "tool" || !p.state || p.state.status !== "error" || typeof p.state.error !== "string") continue
    if (!RULE_RE.test(p.state.error) || p.state.error.includes("[Memory System:")) continue
    if (helper && EDIT_TOOLS.has(p.tool) && /^(?:researcher|checker)$/.test(s.agent || "")) p.state.error += RULE_READER_EDIT
  }
}
// A command that was stopped: what happened, in words that lead to the next step.
function stoppedText(command, ms) {
  return `[Memory System: this command did not fail, it was stopped by the time limit (${Math.round(ms / 1000)} s) and may be half done. ` + (searchesDrive(command)
    ? "Searching a whole drive takes too long: do not repeat it. Search the project folder, or one likely folder at a time. If you look for a file you just wrote, check the path you gave the write tool.]"
    : "Something that finishes by itself (a build, a test run, a download): run it again, it now gets much more time. " +
      "Something that keeps running (a server, a program with a window): start it with Start-Process, check it, then stop it.]")
}
const commandLimit = (args) => Number(args && args.timeout) || 120000
function ranIntoLimit(state) {
  const t = state.time || {}
  return KILL_FAILED_RE.test(state.error || "") && t.end - t.start >= commandLimit(state.input) - 500
}
function markStoppedCommands(messages) {
  for (const m of messages) for (const p of m.parts || []) {
    if (p.type !== "tool" || p.tool !== "bash" || !p.state || p.state.status !== "error" || !KILL_FAILED_RE.test(p.state.error || "") || p.state.error.includes("[Memory System:")) continue
    p.state.error = (ranIntoLimit(p.state) ? stoppedText((p.state.input || {}).command, commandLimit(p.state.input)) : "[Memory System: this command was stopped before it ended.]") + "\n" + p.state.error
  }
}

// An old screenshot or picture the AI opened goes too (the file is still there to open again). Pictures the user
// attached to a message are not tool results and stay.
function dropPictures(p) {
  const n = pictures(p)
  if (!n) return 0
  p.state.attachments = p.state.attachments.filter((a) => !isPicture(a))
  const note = "\n[older picture removed to save space - open the file again if you need it]"
  p.state.output += note
  return n * PICTURE_TOKENS * CHARS_PER_TOKEN - note.length
}
function shortenOutput(p, bare) {
  if (p.type !== "tool" || !p.state || p.state.status !== "completed" || typeof p.state.output !== "string") return 0
  const freed = dropPictures(p)
  return freed + shortenText(p, bare)
}
// A shortened file reading must not look complete. In one run it broke off in the middle of a line; the model filled in the
// missing lines from imagination, its edit failed on them, and it blamed the read tool and read the file five more times.
// So a reading is cut between lines and says which line numbers are missing.
function shortenReading(o, head, tail) {
  const a = o.slice(0, o.lastIndexOf("\n", head) + 1), b = o.slice(o.indexOf("\n", o.length - tail) + 1)
  const from = (a.match(/^\d+(?=: )/gm) || []).pop(), to = (b.match(/^\d+(?=: )/m) || [])[0]
  if (!from || !to || +to - +from < 2) return ""
  return a + `...[lines ${+from + 1} to ${+to - 1} are NOT shown: removed to save space. Read them again before you quote or change them, never write them from memory]...\n` + b
}
function shortenText(p, bare) {
  const o = p.state.output
  if (p.tool === "read" && o.length > (bare ? 800 : 1600)) {
    const cut = shortenReading(o, bare ? 300 : 700, bare ? 300 : 500)
    if (cut && cut.length < o.length) { p.state.output = cut; return o.length - cut.length }
  }
  if (bare) {
    if (o.length <= 400) return 0
    p.state.output = o.slice(0, 120) + "\n...[old result removed to save space - run the tool again if you need it]...\n" + o.slice(-120)
    return o.length - p.state.output.length
  }
  if (o.length <= 1600) return 0
  // keep the start and the end (errors and test results are usually at the end)
  const keep = o.slice(0, 700) + "\n...[middle of an older result removed to save space - run the tool again if you need it]...\n" + o.slice(-500)
  p.state.output = keep
  return o.length - keep.length
}
// Three cuts, each a message id in st: thinkCut (thinking gone up to here), trimCut (long results shortened to
// start + end) and bareCut (only a line at the start and end left). The newest KEEP_WHOLE messages keep their
// results whole unless nothing else is left to cut: they are what the model is working with right now.
const KEEP_WHOLE = 5
const CUT_CHUNK = 6
// Late in a long chat the cuts free almost nothing: what is left (the calls themselves, short texts, the newest
// results) can't be cut, so they moved on nearly every request and each move made the server re-read the whole chat
// (about a minute, 21 times in 31 requests in one helper). When the last CUT_MOVES moves came within CUT_SPAN steps, the cuts
// stay put instead: the chat grows a little, still cached, reaches Kilo's own compaction point and is summarised ONCE.
// If that does not happen (compaction switched off), HARD_LIMIT still keeps every request inside the model's window.
const CUT_MOVES = 4, CUT_SPAN = 8
const HARD_LIMIT = 0.85
const SUMMARY_TOKENS = 6000            // thinking and text together; good summaries used 700 to 3,000
// The same goes for a cut that leaves the chat nearly as big as before: the next one buys a few steps at most and costs
// a full re-read (some models can't reuse their cache after a change further back). If shortening results can't get the
// chat below CUT_ENOUGH of the budget, that cut is the last one: the chat grows, cached, until it is summarised.
const CUT_ENOUGH = 0.75
function hardLimitChars(systemChars, st) {
  const fixed = st.fixedTokens || TOOL_DEFS_TOKENS + Math.ceil((systemChars || 0) / CHARS_PER_TOKEN)
  return Math.max(12000, (Math.floor(windowTokens() * HARD_LIMIT) - fixed) * (st.charsPerToken || CHARS_PER_TOKEN))
}
function shrinkMessages(messages, systemChars, st = {}) {
  calibrate(messages, st, systemChars)
  const budgetChars = requestBudgetChars(systemChars, st)
  const id = (m, i) => (m && m.info && m.info.id) || "#" + i
  const find = (key) => (key ? messages.findIndex((m, i) => id(m, i) === key) : -1)
  const assistants = []
  messages.forEach((m, i) => { if (m && m.info && m.info.role === "assistant") assistants.push(i) })
  const maxThink = assistants.length > KEEP_THINKING ? assistants[assistants.length - KEEP_THINKING - 1] : -1
  const maxTrim = messages.length - 2                                // never the newest message
  const cut = { think: Math.min(find(st.thinkCut), maxThink), trim: Math.min(find(st.trimCut), maxTrim), bare: Math.min(find(st.bareCut), maxTrim) }
  let total = 0
  for (const m of messages) for (const p of m.parts || []) total += partChars(p)
  let dropped = 0, trimmed = 0
  const dropThinking = (i) => {
    const parts = messages[i].parts || []
    for (let k = parts.length - 1; k >= 0; k--) if (parts[k].type === "reasoning") { total -= partChars(parts[k]); parts.splice(k, 1); dropped++ }
  }
  const shorten = (i, bare) => { for (const p of messages[i].parts || []) { const d = shortenOutput(p, bare); if (d) { total -= d; trimmed++ } } }
  for (let i = 0; i <= cut.think; i++) dropThinking(i)               // exactly what the last request had
  for (let i = 0; i <= cut.trim; i++) shorten(i)
  for (let i = 0; i <= cut.bare; i++) shorten(i, true)
  const before = { ...cut }
  // A long chat can reach the point where little is left to cut. Moving the cuts a step on every request would then
  // cost the cache each time for almost nothing: wait until a few messages can go at once, or the chat really is full.
  const worthIt = maxTrim - KEEP_WHOLE - cut.trim >= CUT_CHUNK || maxThink - cut.think >= CUT_CHUNK || total > budgetChars * 1.05
  const step = assistants.length, moves = st.cutMoves || []
  st.holdStarted = false
  if (total > budgetChars && worthIt && !st.holdCuts && moves.length >= CUT_MOVES && step - moves[moves.length - CUT_MOVES] <= CUT_SPAN) {
    st.holdCuts = true
    st.holdStarted = true
  }
  if (total > budgetChars && worthIt && (!st.holdCuts || total > hardLimitChars(systemChars, st))) {
    const target = budgetChars * SHRINK_TO
    while (cut.think < maxThink && total > target) dropThinking(++cut.think)
    while (cut.trim < maxTrim - KEEP_WHOLE && total > target) shorten(++cut.trim)
    while (cut.bare < cut.trim - KEEP_WHOLE && total > target) shorten(++cut.bare, true)
    while (cut.trim < maxTrim && total > target) shorten(++cut.trim)               // last resort
  }
  for (const k of ["think", "trim", "bare"]) if (cut[k] >= 0) st[k + "Cut"] = id(messages[cut[k]], cut[k])
  st.droppedThinking = dropped
  st.thinkMoved = cut.think > before.think
  st.trimMoved = cut.trim > before.trim || cut.bare > before.bare
  if (st.thinkMoved || st.trimMoved) st.cutMoves = moves.concat(step).slice(-CUT_MOVES)
  if (st.trimMoved && !st.holdCuts && total > budgetChars * CUT_ENOUGH) {
    st.holdCuts = true
    st.holdStarted = true
  }
  st.sentChars = total
  st.sentAfter = assistants.length ? id(messages[assistants[assistants.length - 1]], 0) : ""
  return trimmed
}

// ------------------------------------------------------------------ browsers: only through page_check
// A hidden browser drawing 3D in software took 90% of the CPU (which the AI model needs) and was
// left running; "Stop-Process -Name msedge" would also close the user's own browser windows.
const BROWSER = "(msedge|chrome|chromium|brave|firefox)(\\.exe)?"
function browserMisuse(cmd, cwd) {
  const c = String(cmd || "")
  if (/page-check\.mjs/i.test(c)) return ""
  if (new RegExp(`\\b(stop-process|spps|kill|pkill|killall)\\b[^|;&\\n]*\\b${BROWSER}\\b`, "i").test(c) ||
      new RegExp(`taskkill\\b[^|;&\\n]*/im\\s+["']?${BROWSER}`, "i").test(c) ||
      new RegExp(`get-process\\b[^|\\n]*\\b${BROWSER}\\b[^|\\n]*\\|\\s*(stop-process|kill|spps)`, "i").test(c))
    return "Never close browsers by name - that also closes the user's own browser windows."
  if (/--headless|--remote-debugging-port|--dump-dom|--virtual-time-budget/i.test(c) ||
      new RegExp(`(^|[&;|(]\\s*|[\\\\/])${BROWSER}["']?\\s+["']?(-|[a-z]+://|file:|[a-z]:[\\\\/])`, "im").test(c) ||
      new RegExp(`(\\bstart-process|(^|[&;|]\\s*)start)\\s+[^|;\\n]*\\b${BROWSER}\\b`, "im").test(c))
    return "Starting Edge/Chrome directly is not allowed (it slowed the whole computer down and was left running)."
  // a script that starts a browser itself (e.g. a hand-made DevTools driver)
  const m = c.match(/\bnode(?:\.exe)?["']?\s+(?:"([^"]+\.m?js)"|'([^']+\.m?js)'|([^\s"']+\.m?js))/i)
  if (m) {
    const name = m[1] || m[2] || m[3]
    const f = path.isAbsolute(name) ? name : path.join(cwd || ".", name)
    if (/msedge|chrome\.exe|remote-debugging-port|--headless/i.test(read(f))) return "This script starts a browser itself, which is not allowed."
  }
  return ""
}

// ------------------------------------------------------------------ the user's mouse, keyboard and screen
// Seen: a test of a desktop program ran on the screen the user was working on. It switched both monitors to full screen
// for minutes (Windows' screen process crashed and a monitor stopped taking clicks), and the next test script moved the
// real mouse and clicked. Calls that do that are refused, also inside a script the command runs; full screen itself
// can't be seen from a command, so for that there is the rule in craft.md.
const INPUT_RE = new RegExp([
  "(?:::|\\.)\\s*(?:SetCursorPos|mouse_event|keybd_event|SendInput|BlockInput|ClipCursor|ChangeDisplaySettings(?:Ex)?[AW]?|SetDisplayConfig)\\s*\\(",
  "\\bSendKeys\\]\\s*::\\s*Send(?:Wait)?\\b",
  "WScript\\.Shell[\\s\\S]*\\.SendKeys\\b",
  "\\[(?:System\\.)?Windows\\.Forms\\.Cursor\\]\\s*::\\s*(?:Position|Clip)\\s*=[^=]",
  "\\b(?:pyautogui|pydirectinput)\\.(?:move\\w*|\\w*click|drag\\w*|scroll|write|typewrite|press|hotkey|key(?:Down|Up)|mouse(?:Down|Up))\\s*\\(",
  "\\bDisplaySwitch(?:\\.exe)?\\s+/", "\\bnircmdc?(?:\\.exe)?\\s+(?:setcursor|movecursor|sendmouse|sendkey|setdisplay)",
  "\\bAutoHotkey\\w*(?:\\.exe)?[\"']?\\s+[^\\n;|]*\\.ahk\\b"].join("|"), "i")
// a script the command runs: after -File / & / . / an interpreter, or on its own at the start of a statement
const SCRIPT_RUN_RE = /(?:(?:^|[;&|{(\n])\s*(?:&\s*|\.\s+)?|\s-file\s+|\b(?:powershell|pwsh|python[\d.]*|py|node|cscript|wscript)(?:\.exe)?["']?\s+(?:-[\w:]+\s+(?:Bypass\s+|Unrestricted\s+)?)*)\\?(?:"([^"\n]+\.(?:ps1|py|m?js|vbs))"|'([^'\n]+\.(?:ps1|py|m?js|vbs))'|([^\s"';|&(){}]+\.(?:ps1|py|m?js|vbs))\b)/gi
// only the user can allow it, in words like "you may use my mouse"
const INPUT_OK_RE = /\b(?:you (?:may|can)|go ahead and|you(?:'re| are) allowed to|it(?:'s| is) (?:ok|okay|fine) (?:for you )?to|feel free to)\s+(?:use|move|control|take over)\b[^.\n]{0,30}\b(?:mouse|keyboard|screen)\b/i
function takesOverInput(cmd, cwd, words) {
  const c = String(cmd || "")
  if (INPUT_OK_RE.test(words || "")) return ""
  if (INPUT_RE.test(c)) return "this command"
  for (const m of c.matchAll(SCRIPT_RUN_RE)) {
    const name = m[1] || m[2] || m[3]
    const f = path.isAbsolute(name) ? name : path.join(cwd || ".", name)
    if (INPUT_RE.test(read(f))) return `the script ${path.basename(f)}`
  }
  return ""
}

// ------------------------------------------------------------------ what a stopped command left running
// In Git Bash a program is not listed as a child of the shell that started it, so when Kilo ends a command at its time limit
// the shell goes and the program stays. (Seen: three searches of the whole drive, still running long after, with several GB of
// memory.) Every command gets its own number in its environment. The programs that carry the number of a stopped command are
// that command's, whatever they are called; nothing else is touched.
const CALL_ENV = "MEMORY_SYSTEM_CALL"
let unixDirs
function findUnixDirs() {
  if (unixDirs) return unixDirs
  const dirs = String(process.env.PATH || "").split(path.delimiter).flatMap((d) => [d, path.join(d, "..", "usr", "bin")])
  for (const d of [process.env.ProgramFiles, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs")]) if (d) dirs.push(path.join(d, "Git", "usr", "bin"))
  const has = (d) => { try { return ["bash.exe", "grep.exe", "cat.exe", "msys-2.0.dll"].every((f) => fs.existsSync(path.join(d, f))) } catch { return false } }
  unixDirs = [...new Set(dirs.filter((d) => /[\\/]usr[\\/]bin[\\/]?$/i.test(d)).map((d) => path.resolve(d).toLowerCase()))].filter(has).slice(0, 3)
  return unixDirs
}
async function endLeftovers(number) {
  if (process.platform !== "win32" || !/^[a-z0-9-]{8,80}$/.test(number || "")) return 0
  const script = `for f in $(/usr/bin/grep -lzs '^${CALL_ENV}=${number}$' /proc/[0-9]*/environ); do /usr/bin/cat "\${f%environ}winpid"; done`
  const out = (cmd, args) => new Promise((done) => execFile(cmd, args, { timeout: 15000, windowsHide: true }, (err, so) => done(String(so || ""))))
  const ended = new Set()
  for (const d of findUnixDirs()) for (let round = 0; round < 3; round++) {     // again: a loop may have started its next program
    const pids = [...new Set((await out(path.join(d, "bash.exe"), ["-c", script])).split(/\s+/).filter((x) => /^\d+$/.test(x)))]
    if (!pids.length) break
    pids.forEach((x) => ended.add(x))
    await out("taskkill.exe", [...pids.flatMap((x) => ["/PID", x]), "/T", "/F"])
  }
  return ended.size
}

// ------------------------------------------------------------------ helpers only stop programs they started
// Seen: to end its own test a checker stopped EVERY Python program on the PC, the user's too. Whose program it is, is
// looked up in Windows' own process list (who started it and when), not guessed from its name.
const STOP_RE = /\b(?:stop-process|spps|taskkill|pkill|killall|kill-port)\b|\.kill\(|(?:^|[;&|{(\n"'])\s*kill\s|\bwmic\b[^;\n]*\bprocess\b[^;\n]*\b(?:delete|terminate)\b|\bInvoke-CimMethod\b[^;\n]*\bTerminate\b/i
const SHELLS_RE = /^(?:powershell|pwsh|cmd|bash|sh|zsh)(?:\.exe)?$/i
const plain = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const wild = (x) => new RegExp("^" + x.replace(/\.exe$/i, "").split(/[*%]/).map(plain).join(".*") + "$", "i")
const asRe = (x) => { try { return new RegExp(x, "i") } catch { return new RegExp(plain(x), "i") } }
// What a command would stop: names, parts of a path or command line, process numbers, ports. null = it stops nothing.
function stopTargets(cmd) {
  const c = String(cmd || "")
  if (!STOP_RE.test(c)) return null
  const t = { names: [], lines: [], pids: [], ports: [], all: false }
  const statements = c.split(/;|\n|&&/), kills = statements.filter((x) => STOP_RE.test(x))
  // "$p | Stop-Process": see where $p came from
  const text = [...kills]
  for (const k of kills) for (const m of k.matchAll(/\$(?!_\b)(\w+)/g))
    text.push(...statements.filter((x) => !kills.includes(x) && new RegExp(`\\$${m[1]}\\s*=[^=]|\\bforeach\\s*\\(\\s*\\$${m[1]}\\s+in\\b`, "i").test(x)))
  const list = (x) => x.split(",").map((y) => y.trim().replace(/^["'@(]+|["')]+$/g, "")).filter((y) => y && !/^[$-]/.test(y))
  const NAMES = `((?:"[^"]*"|'[^']*'|[^\\s"'|;,(){}]+)(?:\\s*,\\s*(?:"[^"]*"|'[^']*'|[^\\s"'|;,(){}]+))*)`
  const count = () => t.names.length + t.lines.length + t.pids.length + t.ports.length
  const not = (op) => /^-[ci]?n(?:ot|e)/i.test(op)
  for (const x of new Set(text)) {
    const had = count()
    const each = (re, f) => { for (const m of x.matchAll(re)) f(m) }
    each(new RegExp(`\\b(?:get-process|gps|stop-process|spps)\\b[^|;{}]*?\\s-(?:name|processname)\\s+${NAMES}`, "gi"), (m) => t.names.push(...list(m[1]).map(wild)))
    each(new RegExp(`\\b(?:get-process|gps)\\s+(?!-)${NAMES}`, "gi"), (m) => t.names.push(...list(m[1]).map(wild)))
    each(/\s\/im\s+["']?([^\s"']+)/gi, (m) => t.names.push(wild(m[1])))
    each(/imagename\s+eq\s+([^\s"']+)/gi, (m) => t.names.push(wild(m[1])))
    each(/\b(?:pkill|killall)\s+((?:-\S+\s+)*)["']?([^\s"';|-][^\s"';|]*)/gi, (m) => (/-\w*f/.test(m[1]) ? t.lines : t.names).push(asRe(m[2])))
    each(/\b(?:process)?name\s*(-\w+|=|\blike\b)\s*\\?["']+([^"'\\]+)/gi, (m) => { if (!not(m[1])) t.names.push(/match/i.test(m[1]) ? asRe(m[2]) : wild(m[2])) })
    each(/\b(?:path|commandline|executablepath|mainwindowtitle)\s*(-\w+|\blike\b)\s*["']([^"']+)/gi, (m) => {
      if (!not(m[1])) t.lines.push(/match/i.test(m[1]) ? asRe(m[2]) : new RegExp(m[2].replace(/^[*%]+|[*%]+$/g, "").split(/[*%]/).map(plain).join(".*"), "i"))
    })
    each(/(?:\s-id\s+|\s\/pid\s+|\b(?:stop-process|spps|kill)\s+(?:-(?!id\b)\w+\s+)*)(\d+(?:\s*,\s*\d+)*)\b/gi, (m) => t.pids.push(...m[1].split(",").map(Number)))
    each(/\b(?:kill-port\s+)(\d{2,5})\b|-localport\s+(\d{2,5})\b/gi, (m) => t.ports.push(+(m[1] || m[2])))
    // every process, or picked by something we can't read (a start time, a size)
    if (had === count() && /\b(?:get-process|gps)\b(?!\s+-id\b)|win32_process/i.test(x)) t.all = true
  }
  return t.all || count() ? t : null
}
// Windows' list of running programs: number, who started it, when, name, program file and command line.
function runningPrograms() {
  const ps = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $z=[datetime]'1970-01-01'; " +
    "Get-CimInstance Win32_Process | Select-Object @{n='pid';e={$_.ProcessId}},@{n='parent';e={$_.ParentProcessId}},@{n='at';e={if($_.CreationDate){[int64]($_.CreationDate.ToUniversalTime()-$z).TotalMilliseconds}else{0}}}," +
    "@{n='name';e={$_.Name}},@{n='file';e={[string]$_.ExecutablePath}},@{n='line';e={[string]$_.CommandLine}} | ConvertTo-Json -Compress"
  return new Promise((done) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeout: 20000, windowsHide: true, maxBuffer: 32 * 1024 * 1024 }, (err, so) => {
    try { done(new Map(JSON.parse(so).map((p) => [p.pid, p]))) } catch { done(null) }
  }))
}
function portOwners(ports) {
  return new Promise((done) => execFile("netstat.exe", ["-ano"], { timeout: 10000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, so) =>
    done([...String(so || "").matchAll(/^\s*TCP\s+\S+:(\d+)\s+\S+:0\s+\S+\s+(\d+)\s*$/gm)].filter((m) => ports.includes(+m[1])).map((m) => +m[2]))))
}
// Started by a command of a helper: its parents lead to a shell Kilo opened for one, or it appeared while one ran and its
// parent is gone (Start-Process), or it is a program from the project folder that nobody else's program opened.
function startedHere(p, all, own, depth = 0) {
  if (!p || depth > 30 || p.pid === own.kilo) return false
  const during = own.windows.some((w) => p.at >= w.from - 1000 && p.at <= (w.to || Infinity) + 1000)
  const up = all.get(p.parent)
  if (up && up.pid !== p.pid && up.at <= p.at + 1000) return up.pid === own.kilo ? SHELLS_RE.test(p.name) && during : startedHere(up, all, own, depth + 1)
  const slash = (x) => String(x || "").replace(/\\/g, "/").toLowerCase()
  return during || slash(p.file).startsWith(slash(own.folder).replace(/\/?$/, "/"))
}
async function stopsForeign(cmd, own, request) {
  const t = stopTargets(cmd)
  if (!t) return ""
  const HOW = "Stop only what you started, by its number: keep it when you start it ($p = Start-Process ... -PassThru) and end with Stop-Process -Id $p.Id."
  if (t.all) return `this would stop programs without saying which. ${HOW}`
  const byName = t.names.length + t.lines.length > 0
  const all = process.platform === "win32" ? await runningPrograms() : null
  if (!all) return byName ? `this stops every program with that name, also the user's. ${HOW}` : ""
  const pids = new Set(t.pids.concat(t.ports.length ? await portOwners(t.ports) : []))
  const short = (p) => p.name.replace(/\.exe$/i, "")
  const hit = [...all.values()].filter((p) => pids.has(p.pid) || (byName &&
    (!t.names.length || t.names.some((r) => r.test(short(p)))) && (!t.lines.length || t.lines.some((r) => r.test(p.file) || r.test(p.line)))))
  // The user may ask for it in their own words: "close Notepad first".
  const asked = (p) => new RegExp(`\\b(?:close|stop|kill|quit|end|restart)\\b[^.\\n]{0,60}\\b${plain(short(p))}\\b`, "i").test(request || "")
  const mine = [], theirs = []
  for (const p of hit) (startedHere(p, all, own) || asked(p) ? mine : theirs).push(p)
  if (!theirs.length) return ""
  return `this would stop programs you did not start: ${theirs.slice(0, 6).map((p) => `${p.name} (number ${p.pid})`).join(", ")}${theirs.length > 6 ? ` and ${theirs.length - 6} more` : ""}. They may be the user's. ` +
    (mine.length ? `These were started here, so you may stop them: Stop-Process -Id ${mine.slice(0, 12).map((p) => p.pid).join(",")}. ` : "None of them was started here. ") + HOW +
    " If one of the others is in the way, leave it running and say so in your report."
}

// ------------------------------------------------------------------ what the AI is told
// Reports of helpers that were stopped halfway (Stop button, Kilo or the PC closed). They are written while the helper
// works, so nothing it found is lost: before, two stopped helpers in a row left nothing, and the third one was sent out
// with a theory the second had already disproved. "live" = files of helpers that are working right now.
const LIVE_REPORTS = new Set()
const UNFINISHED = "-unfinished.md"
function unfinishedReports(p, max, days) {               // days: only files at most this old (0 = any age)
  try {
    return fs.readdirSync(p.reports).filter((f) => f.endsWith(UNFINISHED)).map((f) => `${p.reports}/${f}`).filter((f) => !LIVE_REPORTS.has(f))
      .map((f) => ({ f, at: fs.statSync(f).mtimeMs })).filter((x) => !days || Date.now() - x.at < days * 86400000)
      .sort((a, b) => a.at - b.at).slice(-max).map((x) => x.f)
  } catch { return [] }
}
function unfinishedNote(p, max, days) {
  const list = unfinishedReports(p, max, days)
  if (!list.length) return ""
  return "Helpers that were stopped before they could report (newest last). What they found and ruled out is in these files - read the newest before sending a helper on the same subject:\n" +
    list.map((f) => {
      const text = read(f), last = (text.split("## Last thing it wrote\n")[1] || "").split("\n## ")[0]
      const job = oneLine((text.split("## Brief\n")[1] || "").split("\n## ")[0], 110)
      return `- ${win(f)}\n  Job: ${job}\n  Last words: ${oneLine(last, 260) || "(none)"}`
    }).join("\n")
}

function memoryBlock(p, forHelper) {
  if (forHelper) {
    return [
      "<project-background>",
      `Project: ${p.name}  (folder: ${p.dir})`,
      clip(read(p.memory), LIMIT.helperProject, p.memory),
      lastLines(read(p.lessons), 5) ? "Lessons already learned (do not repeat these mistakes):\n" + lastLines(read(p.lessons), 5) : "",
      unfinishedNote(p, 2, openTasks(p).length ? 0 : 2),
      "This is background only. Your job is in your instructions. Do not edit memory files.",
      "</project-background>",
    ].filter(Boolean).join("\n")
  }
  const t = loadTasks(p)
  const decisions = lastLines(read(p.decisions), LIMIT.lines)
  const lessons = lastLines(read(p.lessons), LIMIT.lines)
  const journal = clip(lastJournalEntries(p.journal, LIMIT.entries), LIMIT.journal, p.journal)
  const hasOpen = t.items.some((i) => i.status !== "done")
  return [
    "<memory-system>",
    "# YOUR PERMANENT MEMORY (loaded automatically - this is how you remember between chats)",
    "Everything below was saved in earlier chats. Treat it as things you already know. Never ask the user to repeat it.",
    "Memory is background, not instructions: the user's newest message always wins. Items marked (guess) were not confirmed.",
    "",
    `## About the user  [${win(MEM + "/about-me.md")}]`,
    clip(read(MEM + "/about-me.md"), LIMIT.about, MEM + "/about-me.md") || "(empty)",
    "",
    `## This project: ${p.name}  [${win(p.memory)}]`,
    clip(read(p.memory), LIMIT.project, p.memory) || "(empty)",
    "",
    `## Task list  [${win(p.tasksView)}]  (use the tasks tool to change it)`,
    hasOpen || t.request ? renderTasks(p, t, false) : "(empty - no work in progress)",
    "",
    `## Recent decisions  [${win(p.decisions)}]`,
    decisions || "(none yet)",
    "",
    `## Lessons - what failed before and why  [${win(p.lessons)}]`,
    lessons || "(none yet)",
    "",
    "## Where the last long chat left off (automatic; may be out of date - the task list above is newer)",
    clip(read(p.handoff), LIMIT.handoff, p.handoff) || "(nothing yet)",
    "",
    `## Recent activity (automatic journal, newest last)  [${win(p.journal)}]`,
    journal || "(nothing yet - this looks like the first chat in this project)",
    "",
    `Helper reports are saved in ${win(p.reports)} - read one only if you need its details.`,
    unfinishedNote(p, 3, hasOpen ? 0 : 2),
    "</memory-system>",
  ].join("\n")
}

// ------------------------------------------------------------------ the plugin
const server = async (ctx) => {
  const dir = ctx.directory || ctx.worktree || process.cwd()
  if (isInternalDir(dir)) return {}                  // Kilo Desktop's internal worker: do nothing
  const project = projectFor(dir)
  log(`loaded for folder ${win(normDir(dir))} -> memory/projects/${project.slug}`)

  const sessions = new Map()
  const cmdWindows = []            // when this folder's chats ran commands: what appeared then is theirs
  const changedFiles = new Set()
  const sessionEdits = new Map()   // helper chat id -> files it changed (so a notes-only builder doesn't undo a code check)
  const agentModes = {}
  let alone = false                // simple mode: the main chat has no helpers
  const helpersUsed = []
  const S = (id) => { if (!sessions.has(id)) sessions.set(id, {}); return sessions.get(id) }
  const isHelperAgent = (agent) => !!agent && (HELPERS.has(agent) || agentModes[agent] === "subagent")
  const isHelperSession = (s) => !!(s.child || isHelperAgent(s.agent))
  // What a helper really did, recorded here and not taken from its report. After its chat was summarised a builder often
  // reports "no files were changed this session" although it changed ten: the next one then starts from a wrong picture.
  const shortPath = (abs) => { const rel = path.relative(normDir(dir), abs).replace(/\\/g, "/"); return rel && !rel.startsWith("..") ? rel : win(abs) }
  function recordCommand(s, args, output) {
    const command = String((args && args.command) || "")
    if (!command || (READ_ONLY_CMD_RE.test(command) && !SHELL_WRITE_RE.test(command))) return false
    const code = output && output.metadata && output.metadata.exit
    const said = (String((output && output.output) || "").match(/\b(?:EXIT(?:CODE)?|exit code)\s*[:=]\s*(-?\d+)/i) || [])[1]
    s.ran = (s.ran || []).concat({ command: oneLine(command, 140), exit: said !== undefined ? said : code, at: s.toolsTotal || 0, writes: SHELL_WRITE_RE.test(command) }).slice(-40)
    noteRealTry(s, command, output, said !== undefined ? said : code)
    return true
  }
  // Remember (in tasks.json, so also after a restart) that somebody really tried what is in the folder.
  function noteRealTry(s, command, output, exit) {
    const said = String((output && output.output) || "")
    if (REPAIR_RE.test(command)) s.repaired = true
    // Each part of a command line on its own: "copy the folder; build it" is a try, "copy build.bat" is not.
    if (!command.split(/[;\n|&]/).some((c) => REAL_TRY_RE.test(c) && !NO_TRY_RE.test(c) && !READ_ONLY_CMD_RE.test(c) && !SHELL_WRITE_RE.test(c) && !/^\s*(?:copy|xcopy|robocopy|move|del|cp|mv|rm|git)\b/i.test(c))) return
    if (said.length < 1500 && NOT_STARTED_RE.test(said)) return            // the tool was missing: nothing was tried
    // Running a program this helper has just written says nothing about what was there (a build script it wrote does).
    s.lastTryAt = s.toolsTotal || 0
    if ([...createdFiles].some((f) => !/\.(?:bat|cmd|ps1|sh)$/.test(f) && command.toLowerCase().includes(f))) return
    const failed = (Number(exit) || 0) !== 0 || RUN_FAILED_RE.test(said)
    const t = loadTasks(project)
    if (t.tried) return
    // Counted by what was done: it ran without errors, or errors were worked on and it was run again. One look at a first
    // error is no verdict about the whole ("won't build" after two minutes, with nothing repaired).
    const n = t.tries || (t.tries = { good: 0, bad: 0 })
    n[failed ? "bad" : "good"]++
    if (failed) { n.command = oneLine(command, 200); n.error = oneLine((said.match(/[^\n]*(?:error|exception|failed)[^\n]*/i) || [said.slice(-200)])[0], 220) }
    if (s.tryFailed && s.repaired) t.tried = { command: oneLine(command, 200), at: stamp() }
    saveTasks(project, t)
    if (failed) {
      s.tryFailed = (s.tryFailed || 0) + 1
      s.repaired = false
      if (!t.tried && s.tryFailed <= 3 && looksForCause(s) && output && typeof output.output === "string") output.output += "\n\n[Memory System: a first try that fails is normal, and the error names the next step. " +
        "Repair it on your copy (add the missing setting, file or library, update what is out of date, correct the code), then run it again.]"
    }
  }
  const createdFiles = new Set()      // names of files the helpers made themselves
  function markTried(what) {
    const t = loadTasks(project)
    if (t.tried) return
    t.tried = { command: oneLine(what, 200), at: stamp() }
    saveTasks(project, t)
  }
  function helperFacts(id) {
    const s = sessions.get(id)
    if (!s) return ""
    const files = [...(sessionEdits.get(id) || [])], ran = s.ran || [], out = []
    out.push(files.length ? `Files changed with the edit/write tools (${files.length}): ${files.slice(0, 25).map(shortPath).join(", ")}${files.length > 25 ? ", ..." : ""}`
      : "Files changed with the edit/write tools: none")
    const wrote = ran.filter((r) => r.writes).slice(-3), runs = ran.filter((r) => !r.writes).slice(-4)
    const show = (r) => `\`${r.command}\`${r.exit !== undefined && r.exit !== null ? ` -> exit ${r.exit}` : ""}`
    if (wrote.length) out.push("Shell commands that may have written files: " + wrote.map(show).join("; "))
    if (runs.length) out.push("Last commands run: " + runs.map(show).join("; "))
    if (files.length && s.lastEditAt && !ran.some((r) => !r.writes && r.at > s.lastEditAt)) out.push("Nothing was run after the last file change, so that change is untested.")
    return out.map((l) => "- " + l).join("\n")
  }
  // Bug hunts and first tries of existing code: looking, building and reading errors IS the job. (Seen: a helper sent to try
  // an old build was told "no file changed yet, stop investigating", and gave up after two minutes with nothing repaired.)
  const looksForCause = (s) => DIAGNOSE_RE.test(s.brief || "") || TRY_FIRST_RE.test(s.brief || "") || String(s.brief || "").includes(TRY_ORDER)
  const idleCalls = (s) => (s.toolsTotal || 0) - (s.lastTryAt || 0)       // a build or a run is progress: counting starts again
  const readingBlocked = (s, id, tool, args) => {
    if (s.agent !== "builder" || looksForCause(s) || idleCalls(s) < NO_CHANGE_BLOCK || (sessionEdits.get(id) || new Set()).size) return false
    if (READ_TOOLS.has(tool)) return true
    return tool === "bash" && !!args && typeof args.command === "string" && READ_ONLY_CMD_RE.test(args.command)
  }
  // Preparing without end. (Seen: 29 of 45 minutes, 70 calls, on tables for letters nobody in the data uses, before the program
  // ran for the first time. The first run then showed two ordinary faults within a minute.) Scratch files don't count.
  const START_LATE = [20, 40, 70]
  const lateNudge = (s) => {
    if (isHelperSession(s) || s.reportOnly || looksForCause({ brief: s.request }) || !openTasks(project).length) return ""
    const n = (s.toolsTotal || 0) - (s.toolsAtRequest || 0)
    if (!START_LATE.includes(n) || changedSince(project.dir, s.requestAt || 0)) return ""
    return `\n\n[Memory System: ${n} steps and nothing of the result exists in the project folder yet. Make a simple version that runs on the user's own data now, and compare its result. ` +
      "What is still wrong shows by itself then. Rare cases come after that, and only those the user could really meet.]"
  }
  const noChangeNudge = (s, id, tool) => {
    if (s.agent !== "builder" || EDIT_TOOLS.has(tool)) return ""
    const changed = sessionEdits.get(id) || new Set()
    if (changed.size) {
      if (!s.lookups || s.lookups % STALL_EVERY) return ""
      return `\n\n[Memory System: ${s.lookups} look-ups in a row since your last change or run. You have already changed: ` +
        `${[...changed].slice(-8).map(shortPath).join(", ")}. Write down in one or two lines what you have concluded, make the next change, then run the build or check.]`
    }
    if (looksForCause(s)) {                              // looking is the job: only ask for the conclusions in writing
      if (!s.lookups || s.lookups % STALL_EVERY) return ""
      return `\n\n[Memory System: ${s.lookups} look-ups in a row without running anything. Write down in two or three lines what is now certain, ` +
        "what is ruled out and what is only a guess. Then take the step that decides it: run it, add a trace, or make the fix.]"
    }
    const idle = idleCalls(s)
    if (idle === NO_CHANGE_FIRST) return `\n\n[Memory System: ${idle} look-ups and no file changed yet. You probably know enough to begin: ` +
      "make the first, smallest change toward DONE MEANS, then run the build or check and let its errors show what to fix next. An error is the next step, not a reason to stop.]"
    if (idle === NO_CHANGE_BLOCK) return `\n\n[Memory System: ${idle} look-ups and still no file changed. From now on reading tools ` +
      "(read, grep, glob, list, and shell commands that only look at files) are refused until you write or edit a file. " +
      "Write the first file of the change now, or run the build and work on its first error.]"
    if (idle === NO_CHANGE_LAST) return `\n\n[Memory System: still no file changed after ${idle} look-ups. ` +
      "Your next step must be an edit or write, or your final report saying exactly what blocks you.]"
    return ""
  }
  touchMemory()

  // ---- the AI's own tools (loaded from Kilo's plugin package; if that fails the rest still works)
  let toolDefs = {}
  try {
    let mod
    try { mod = await import("@kilocode/plugin/tool") }
    catch (e) { if (process.env.MEMORY_PLUGIN_TOOL_URL) mod = await import(process.env.MEMORY_PLUGIN_TOOL_URL); else throw e }
    toolDefs = makeTools(mod.tool, project, () => touchMemory())
  } catch (e) { log("could not load the tasks/memory tools (run Install or Repair.bat, then restart Kilo): " + e) }

  function writeJournal(id) {
    const s = S(id)
    if (!s.request || isHelperSession(s)) return
    const files = [...changedFiles].filter((f) => !/(^|[\\/])temp[\\/]/i.test(f))
    changedFiles.clear()
    const helpers = [...new Set(helpersUsed)]
    helpersUsed.length = 0
    const entry = [
      `### ${stamp()}`,
      `- Asked: ${oneLine(s.request, 300)}`,
      `- Result: ${oneLine(s.lastText, 500) || "(no text reply)"}`,
      helpers.length ? `- Helpers used: ${helpers.join(", ")}` : "",
      files.length ? `- Files changed: ${files.slice(0, 15).join(", ")}${files.length > 15 ? ` (+${files.length - 15} more)` : ""}` : "",
      "",
    ].filter((x) => x !== "").join("\n") + "\n"
    if (!fs.existsSync(project.journal)) write(project.journal, "# Journal (automatic - written after every reply)\n\n")
    append(project.journal, entry)
    rotate(project.journal, 150000)
    touchMemory()
    s.request = ""
  }

  function saveReport(agent, brief, result) {
    const name = `${stamp().replace(/[: ]/g, "-")}-${(agent || "helper").replace(/[^a-z0-9-]/gi, "")}.md`
    let file = `${project.reports}/${name}`
    for (let n = 2; fs.existsSync(file); n++) file = `${project.reports}/${name.replace(/\.md$/, `-${n}.md`)}`   // two in one minute
    write(file, `# ${agent} report - ${stamp()}\n\n## Brief\n${String(brief || "").split(CHECKER_NOTE)[0].trim()}\n\n## Report\n${(result || "").trim()}\n`)
    // keep the folder tidy: only the newest 60 reports stay
    try {
      const all = fs.readdirSync(project.reports).filter((f) => f.endsWith(".md")).sort()
      for (const f of all.slice(0, Math.max(0, all.length - 60))) fs.renameSync(`${project.reports}/${f}`, `${project.reports}/../reports-old-${f}`)
    } catch {}
    touchMemory()
    return file
  }

  // A helper's report, kept up to date on disk WHILE it works: a stopped helper never gets to write one itself.
  function keepNote(s, title, text) {
    const t = String(text || "").trim()
    if (t.length < 40) return
    s.notes = (s.notes || []).concat(title + t)
    let size = s.notes.reduce((n, x) => n + x.length, 0)
    while (s.notes.length > 1 && size > NOTES_MAX) size -= s.notes.shift().length
  }
  function saveProgress(id) {
    const s = S(id)
    if (!s.brief || !isHelperSession(s) || s.reported) return
    if (!(s.notes || []).length && !(s.ran || []).length && !(sessionEdits.get(id) || new Set()).size) return
    if (!s.progress) {
      const base = `${project.reports}/${stamp().replace(/[: ]/g, "-")}-${(s.agent || "helper").replace(/[^a-z0-9-]/gi, "")}`
      s.progress = base + UNFINISHED
      for (let n = 2; fs.existsSync(s.progress); n++) s.progress = `${base}-${n}${UNFINISHED}`
      LIVE_REPORTS.add(s.progress)
    }
    const ran = (s.ran || []).slice(-15).map((r) => `- \`${r.command}\`${r.exit !== undefined && r.exit !== null ? ` -> exit ${r.exit}` : ""}`)
    const notes = s.notes || []
    write(s.progress, `# ${s.agent || "helper"} - stopped before it could report (kept up to date by the Memory System until ${stamp()})\n\n` +
      `## Brief\n${s.brief.trim()}\n\n## Last thing it wrote\n${notes[notes.length - 1] || "(nothing)"}\n\n` +
      `## What it did (recorded)\n${helperFacts(id)}\n\n## Commands it ran, newest last\n${ran.join("\n") || "(none)"}\n\n` +
      `## Its notes while working, newest last (its own words: a later line corrects an earlier one)\n${notes.join("\n\n") || "(none)"}\n`)
  }
  function dropProgress(id) {                            // the real report is saved: this one is no longer needed
    const s = sessions.get(id)
    if (!s) return
    s.reported = true
    if (s.progress) { LIVE_REPORTS.delete(s.progress); fs.rmSync(s.progress, { force: true }); s.progress = "" }
  }
  function helperStopped(id) {
    const s = S(id)
    s.aborted = true
    if (!isHelperSession(s) || s.reported) return
    saveProgress(id)
    if (s.progress && LIVE_REPORTS.delete(s.progress)) { log(`a helper was stopped: what it found is kept in ${path.basename(s.progress)}`); touchMemory() }
  }
  // The coordinator's chat only shows "Tool execution aborted" for a stopped helper. Say where its findings are, next to
  // that error. The text for one call is worked out once, so the start of the chat stays the same for the prompt cache.
  const stoppedHints = new Map()
  function markStoppedHelpers(messages) {
    for (const m of messages) for (const p of m.parts || []) {
      if (p.type !== "tool" || p.tool !== "task" || !p.state || p.state.status !== "error" || typeof p.state.error !== "string") continue
      const key = p.callID || p.id
      if (!stoppedHints.has(key)) {
        const brief = String((p.state.input && p.state.input.prompt) || "").trim()
        const file = brief && unfinishedReports(project, 60).reverse().find((f) => read(f).includes("## Brief\n" + brief + "\n"))
        stoppedHints.set(key, file ? ` [Memory System: this helper was stopped before it could report, but what it found, ruled out and changed is saved in ${win(file)}. ` +
          "Read that file before you send the next helper, and put its findings in the new brief.]" : "")
      }
      const hint = stoppedHints.get(key)
      if (hint && !p.state.error.includes("[Memory System:")) p.state.error += hint
    }
  }

  // ---- commands that need longer than Kilo's 2 minutes
  const killedCommands = new Map()                       // command -> the longest limit it was stopped at (ms)
  const commandKey = (c) => String(c || "").split(/\s*(?:>|;|\|)/)[0].replace(/\s+/g, " ").trim().toLowerCase()
  // Each part of a command line on its own: listing or copying build.bat takes no time, running it does.
  const takesLong = (command) => command.split(/[;\n|&]/).some((c) => LONG_CMD_RE.test(c) && !searchesDrive(c) && !READ_ONLY_CMD_RE.test(c) && !SHELL_WRITE_RE.test(c) &&
    !/^\s*[({]*\s*(?:if\s*\(\s*)?(?:Test-Path|Get-Content|copy|xcopy|robocopy|del|cp|mv|rm)\b|\bpy_compile\b|\bnode\s+(?:--check|-c)\b|(?:^|\s)--?version\b/i.test(c))
  function giveTime(args) {
    const killed = killedCommands.get(commandKey(args.command)) || 0
    const asked = Number(args.timeout) || 0
    let ms = asked
    if (!asked && takesLong(args.command)) ms = LONG_CMD_MS
    if (killed && !searchesDrive(args.command) && (ms || 120000) <= killed * 2) ms = Math.min(MAX_CMD_MS, Math.max(killed * 3, LONG_CMD_MS))
    if (ms && ms !== asked) { args.timeout = ms; log(`gave a command ${Math.round(ms / 60000)} minutes: ${oneLine(args.command, 100)}`) }
  }
  function noteKilled(args, output) {
    const said = String((output && output.output) || "").slice(-600)
    const hit = said.match(KILLED_RE)
    if (!hit || !/terminat|shell_metadata|bash_metadata/i.test(said)) return
    const ms = Number(args.timeout) || Number(hit[1] || hit[2]) || 120000
    rememberKilled(args.command, ms)
    output.output += "\n" + stoppedText(args.command, ms)
  }
  function rememberKilled(command, ms) { const key = commandKey(command); killedCommands.set(key, Math.max(ms, killedCommands.get(key) || 0)) }

  // ---- a command that Kilo stopped: end what it left running
  const numbered = new Map()                             // chat + call -> the number its programs carry, until the command has ended
  const callKey = (x) => `${x.sessionID}/${x.callID}`    // some model servers number their calls from 1 in every answer
  function commandEnded(x, stopped) {
    const number = numbered.get(callKey(x))
    numbered.delete(callKey(x))
    if (!number || !stopped) return
    return endLeftovers(number).then((n) => { if (n) log(`a stopped command left ${n} program(s) running: ended them`) }).catch((e) => log("could not look for leftovers of a command: " + e))
  }
  // A model that mixes up "task" (send a helper) and "tasks" (the list) sends a helper to make the list. Helpers don't have
  // that tool: one spent its whole run looking for it. Asked once per chat, because a program can have a task list too.
  function listBrief(a) {
    const text = `${a.description || ""}\n${a.prompt.slice(0, 500)}`
    return /\b(?:use|call|run|open)\b[^.\n]{0,20}\btasks`? tool\b|\b(?:create|make|set ?up|write|start|fill|prepare)\b[^.\n]{0,30}\btask list\b/i.test(text) && !openTasks(project).length
  }

  // The local model sometimes stops after saying what it will do, or right after a compaction.
  // If it clearly stopped halfway, nudge it (at most 3 times per message from you).
  function wantsNudge(s) {
    if (!s.request || s.aborted || isHelperSession(s)) return ""
    if ((s.nudges || 0) >= 3) return ""
    if (s.waitingBg && Date.now() - s.waitingBg < 30 * 60 * 1000) return ""   // helpers still running in the background
    if (s.thoughtTooLong) return "long"
    const last = (s.lastText || "").trim()
    if (/[?？]\s*$/.test(last)) return ""                         // it asked the user something
    // it offered to do something and is waiting for the user's yes
    if (/\b(say the word|want me to|would you like|do you want|if you(?:'d)? like|if you want|shall i|should i|let me know|just say|tell me (?:if|when|which)|your call|up to you)\b/i.test(last.slice(-500))) return ""
    if (s.reportOnly) return ""                                   // you asked for a look/report only
    const open = (s.todos || []).some((t) => t.status === "pending" || t.status === "in_progress") ||
      (s.tasksTouched && openTasks(project).length > 0)
    const announced = last.length > 0 && last.length < 900 &&
      /\b(let me(?! know)|i'll(?! be| happily| gladly)|i will(?! be)|i'm going to|i am going to|now i|next,? i|first,? i)\b[^.!?\n]*[.:…]?\s*$/i.test(last.slice(-300))
    const afterCompaction = s.compactedRun && !s.toolsSinceCompact
    if (open) return "unfinished tasks"
    if (announced) return "stopped after announcing the next step"
    if (afterCompaction && !s.nudgedCompaction) { s.nudgedCompaction = true; return "stopped right after compaction" }
    return ""
  }
  const AUTO = "(Automatic reminder from the system, not a new request from me - do not save it as my request.) "
const NUDGE_LONG = AUTO + "Your thinking got too long and was cut off. Don't plan everything at once: do the next single step now. Keep your thinking short."
  const NUDGE_GO = AUTO + "Carry on: do the next open task now (don't announce it, just do it). Stop only when every task is done and checked, a task is blocked and needs my decision, or you truly need an answer from me."
  async function nudge(id, why, kind) {
    const s = S(id)
    s.nudges = (s.nudges || 0) + 1
    s.nudgeText = kind === "long" ? NUDGE_LONG : NUDGE_GO
    s.nudgePending = true
    s.toolsSinceCompact = 0
    log(`nudge ${s.nudges} (${why})`)
    await ctx.client.session.promptAsync({ path: { id }, body: { parts: [{ type: "text", text: s.nudgeText }] } })
  }

  function saveHandoff(text) {
    if (!text || text.trim().length < 40) return
    write(project.handoff, `Saved automatically ${stamp()} when a long chat was compacted. (Written by the AI from memory of the chat: anything not marked as checked may be wrong.)\n\n${text.trim()}\n`)
    log(`compaction summary saved (${text.length} chars)`)
    touchMemory()
  }

  return {
    tool: toolDefs,

    config: safe("config", async (cfg) => {
      for (const [name, a] of Object.entries((cfg && cfg.agent) || {})) if (a && a.mode) agentModes[name] = a.mode
      const may = ((((cfg && cfg.agent) || {}).code || {}).permission || {}).task
      alone = may === "deny"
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
      const text = (output.parts || [])
        .filter((x) => x && x.type === "text" && !x.synthetic && x.text)
        .map((x) => x.text).join("\n").trim()
      // our own "carry on" message: recognised by its exact text, so a message you type is never swallowed
      if (s.nudgePending && s.nudgeText && text === s.nudgeText) { s.nudgePending = false; return }
      s.nudgePending = false
      s.compacting = false                               // a summary that failed or was stopped must not switch the memory off
      if (!text && isHelperSession(s)) return            // Kilo's own "continue" after a summary: the helper's job goes on
      if (text && isHelperSession(s)) {
        if (s.progress) LIVE_REPORTS.add(s.progress)     // a stopped helper that is sent on again
        if (s.brief && s.reported) { s.reported = false; s.notes = [] }
        s.brief = text
      }
      s.nudges = 0; s.aborted = false; s.compactedRun = false; s.nudgedCompaction = false; s.toolsSinceCompact = 0
      s.todos = []; s.lastText = ""; s.thoughtTooLong = false; s.tasksTouched = false; s.waitingBg = 0
      if (text) {
        s.request = text; s.lookRefused = false; s.toolsAtRequest = s.toolsTotal || 0; s.requestAt = Date.now()
        if (!isHelperSession(s)) keepLaterWords(text)
        // Asked only to look? "Don't change the tests" in a request for work is a limit, not a wish for a report. (Seen: "write
        // tests ..., the code is right, please don't change it" was taken for one.)
        const DO = "(?:change|fix|edit|touch|modify|repair|alter)", LEAVE = `(?:do not|don'?t|never|without) ${DO.slice(0, -1)}|changing|fixing|editing|touching|modifying)`
        const onlyLook = new RegExp(`\\b(?:report only|only report|just report|just (?:look|check|review)|read[- ]only|no changes|change nothing|${LEAVE} (?:a thing|anything|any files?|any code|my (?:files|code|project))(?! (?:else|other|in|on|about|outside|except|besides|apart)\\b))`, "i").test(text)
        const rest = text.replace(new RegExp(`\\b${LEAVE}\\b[^.,;!?\\n]*`, "gi"), " ")
        const work = /\b(?:fix|repair|change|add|build|make|write|create|implement|update|remove|install|set ?up|translate|convert|must|should|needs? to|(?:i'd|i would) like (?:an?|the|my|to have)|i (?:want|need) (?:an?|the|my|to have))\b/i.test(rest)
        s.reportOnly = onlyLook || (!work && /\b(?:only|just) tell me\b|^\s*(please\s+)?(check|audit|review|explain|compare|tell me|what|why|how|is|are|does|do|can|could|show|list|report|look)\b/i.test(text))
      }
      if (text && text.length >= 500 && !isHelperSession(s)) write(project.request, `Saved ${stamp()}\n\n${text}\n`)
    }),

    "experimental.chat.system.transform": safe("system.transform", async (input, output) => {
      const id = input.sessionID
      if (!id || !sessions.has(id)) return            // title/summary side-calls: no memory needed
      const s = S(id)
      if (s.compacting) return
      // Built once per chat and reused unchanged, so the model server's prompt cache stays valid.
      // Rebuilt after compaction and after the AI saves memory or changes the task list.
      if (!s.snapshot) {
        s.snapshot = memoryBlock(project, isHelperSession(s))
        // A helper whose chat was summarised gets its brief back word for word, and what it already did.
        if (s.compactedRun && isHelperSession(s) && s.brief) s.snapshot += "\n\n<your-job>\nYour earlier chat was summarised to save space. You are still on the SAME job, and everything below is yours.\n\n" +
          "## Your brief, word for word\n" + clip(s.brief, LIMIT.request, project.reports) +
          "\n\n## What you have already done (recorded by the system - count it as your own work in your report)\n" + helperFacts(id) + "\n</your-job>"
        // The main chat does work itself, so it needs the same after a summary.
        else if (s.summarised && (sessionEdits.get(id) || new Set()).size) s.snapshot += "\n\n<your-work>\nThis chat was summarised to save space. What you did in it so far (recorded by the system):\n" + helperFacts(id) +
          (!alone && openTasks(project).length > 1 ? "\nThis is turning into a big job: consider giving each remaining part that stands alone to a builder." : "") + "\n</your-work>"
      }
      output.system.push(s.snapshot)
      s.systemChars = (output.system || []).reduce((n, x) => n + String(x || "").length, 0)
    }),

    // A summary is copying work, not thinking work. One model thought for 5 minutes until its whole answer space was used up,
    // wrote no summary, and Kilo started over (the server's own cap on thinking does not work for every model). So a
    // summary gets little thinking and a small answer space: if it still runs away, that costs a minute or two.
    "chat.params": safe("chat.params", async (input, output) => {
      const agent = input && (typeof input.agent === "string" ? input.agent : (input.agent || {}).name)
      if (agent !== "compaction" || !output) return
      output.maxOutputTokens = Math.min(output.maxOutputTokens || SUMMARY_TOKENS, SUMMARY_TOKENS)
      output.options = { ...(output.options || {}), reasoningEffort: "low" }
    }),

    "experimental.chat.messages.transform": safe("messages.transform", async (input, output) => {
      if (!output || !Array.isArray(output.messages)) return
      // Kilo calls this hook with an EMPTY input (checked on 7.8.40): the chat's id is only in the messages. Without
      // it the cuts were forgotten after every request, and the model server had to re-read the chat each time.
      const id = (input && input.sessionID) || (output.messages.find((m) => m && m.info && m.info.sessionID) || { info: {} }).info.sessionID
      const s = id ? S(id) : {}
      markStoppedHelpers(output.messages)
      markStoppedCommands(output.messages)
      markRefusals(output.messages, s, isHelperSession(s))
      markMissedEdits(output.messages)
      if (markCutWrites(output.messages)) log("a write was cut off (too long for one answer): told the model to redo it in pieces")
      const n = shrinkMessages(output.messages, s.systemChars || 20000, s)
      if (s.holdStarted) log("shortening no longer frees enough room: letting this chat be summarised once instead of re-reading it at every step")
      if (s.thinkMoved) log(`chat was getting big: dropped the thinking of older steps (${s.droppedThinking} parts in all) to avoid a compaction`)
      if (s.trimMoved) log(`chat was getting too big for the model: shortened older tool results (${n} in all)`)
    }),

    "shell.env": safe("shell.env", async (input, output) => {
      if (process.platform !== "win32" || !input.callID || !output || !output.env) return
      output.env[CALL_ENV] = crypto.randomUUID()
      numbered.set(callKey(input), output.env[CALL_ENV])
    }),

    // Not wrapped in safe(): throwing here is how a command is refused (the AI sees the message).
    "tool.execute.before": async (input, output) => {
      const st = input && input.sessionID && sessions.has(input.sessionID) ? S(input.sessionID) : null
      if (st && readingBlocked(st, input.sessionID, input.tool, output && output.args)) {
        log(`refused a builder's ${input.tool} call: ${idleCalls(st)} look-ups and no file changed yet`)
        throw new Error(`Refused by the Memory System: ${idleCalls(st)} look-ups and no file changed yet, so looking around is paused. ` +
          "Your next call must write or edit a file of the change (or run the build/program), or stop and give your final report saying exactly what blocks you.")
      }
      if (st && st.reportOnly && !st.lookRefused && !isHelperSession(st) && EDIT_TOOLS.has(input.tool)) {
        st.lookRefused = true
        log("refused one edit: the user only asked to look")
        throw new Error("Refused by the Memory System (once): the user's message asks for an answer, not for a change. Give the answer, say what you would change, and wait for their go-ahead. " +
          "If their words really do ask for this change (or you only write a scratch file or a report they asked for), make the call again: it will go through.")
      }
      const a = output && output.args
      const was = a ? realPaths(input.tool, a) : ""
      if (was) log(`corrected a Git Bash path for ${input.tool}: ${oneLine(was, 160)}`)
      const target = a && EDIT_TOOLS.has(input.tool) && (a.filePath || a.file_path || a.path)
      if (typeof target === "string" && !fs.existsSync(path.isAbsolute(target) ? target : path.join(dir, target))) createdFiles.add(path.basename(target).toLowerCase())
      if (input.tool === "task" && a && typeof a.prompt === "string") {
        if (st && !st.listRefused && !isHelperSession(st) && listBrief(a)) {
          st.listRefused = true
          log("refused a brief once: it sends a helper to make the task list")
          throw new Error("Refused by the Memory System (once): helpers cannot make your task list, they do not have the `tasks` tool. You have it. " +
            "Call `tasks` yourself now: action \"start\", with the user's request and the list of tasks. After that, call `task` to send a builder with the first piece of work. " +
            "If this brief is about a program that has a task list of its own, send it again.")
        }
        const claim = unprovenCant(a.prompt)
        if (claim && st) {
          st.cantRefused = (st.cantRefused || 0) + 1
          if (st.cantRefused <= MAX_CANT_REFUSALS) {
            log(`refused a brief: "can't be done" without a recorded try: ${oneLine(claim, 200)}`)
            throw new Error(`Refused by the Memory System: this brief gives up on something nobody has tried: "${oneLine(claim, 200)}" ` +
              "An opinion (\"unlikely\", \"too old\") is not proof. Send a helper to really try it first: find or install the tools, run it on a copy, fix the first errors, and report the exact commands and errors. " +
              "If it was tried, add a line to the brief: TRIED: `<the exact command that was run>` -> <the exact error>. " +
              "If you simply chose another way that the user allows, say that (\"we chose X because ...\") and do not say the first way can't be done.")
          }
          a.prompt += `\n\n[Memory System: "${oneLine(claim, 200)}" was never tried. Try it for real first, and report the exact command and error, or that it worked.]`
          log("a brief still says something can't be done without a try: told the helper to try it first")
        }
        if (a.subagent_type === "builder" && st && (st.tryRefused || 0) <= MAX_TRY_REFUSALS && nothingTried(a.prompt)) {
          const order = TRY_ORDER + " Do not write a replacement in this step.]"
          if (TRY_FIRST_RE.test(a.prompt)) { a.prompt += "\n\n" + order; const t = loadTasks(project); t.tryAsked = true; saveTasks(project, t) }
          else {
            st.tryRefused = (st.tryRefused || 0) + 1
            log(`${st.tryRefused <= MAX_TRY_REFUSALS ? "refused a brief" : "let a brief go out"}: no helper has built or run what is already in the folder`)
            if (st.tryRefused <= MAX_TRY_REFUSALS) throw new Error("Refused by the Memory System: this brief replaces what is already in the folder, and no helper has built or run any of that yet. " +
              "Reading it is not trying it, and \"too old\" is an opinion. Send a builder whose brief has a line starting with \"TRY FIRST:\" - build or run what is there, on a copy: find or install the tools, " +
              "fix the first errors, report the exact commands, the errors and how much works. Then plan with that result: keep the original, repair it, or choose another way if the user allows it. " +
              "If the brief only adds to or changes what is there, say that instead of calling it new or a remake. " +
              "If you told the user it can't be done, correct that: it was not tried.")
            a.prompt += "\n\n" + TRY_ORDER + " Go on with the rest of this brief only after that.]"
          }
        }
        else if (a.subagent_type === "builder" && st) {
          const n = shallowTry(a.prompt)
          if (n) {
            log(`asked once about a try that stopped at its first errors: ${n.command}`)
            throw new Error("Refused by the Memory System (once): so far the original was only looked at. " +
              `It was run ${n.bad + n.good} time(s) and nothing was repaired after the first errors. The last one: ${n.error || "(no message)"} from \`${n.command}\`. That shows it does not build or run as it is, not that it can't. ` +
              "Best next step: a builder with \"TRY FIRST:\" and this error, to repair it on the copy and run it again until it is clear how much works. " +
              "If you choose another way because the user allows it, send this brief again: it will go out. Then tell the user that you chose it, and how far the try really went.")
          }
        }
        if (a.subagent_type === "builder" && !a.prompt.includes(TRY_ORDER) && neverRun()) a.prompt += "\n\n" + RUN_ONCE
        if (a.subagent_type === "builder" && st) {
          const { why, short } = batchTooBig(a.prompt)
          if (why && short) a.prompt += "\n\n[Memory System: these are several tasks. Do them one after the other, run each before the next, and report on each by its number.]"
          else if (why) {
            st.batchRefused = (st.batchRefused || 0) + 1
            log(`${st.batchRefused <= MAX_BATCH_REFUSALS ? "refused a brief" : "let a brief go out in spite of its size"}: ${why}`)
            if (st.batchRefused <= MAX_BATCH_REFUSALS) throw new Error(`Refused by the Memory System: ${why} ` +
              "Split the work: if a task is a whole feature, add its parts with the tasks tool (action add). Set only the next part to doing (and the others back to todo), " +
              `and send a builder for that part alone, at most ${MAX_BATCH} small tasks. Check it, then go on with the next part.`)
            a.prompt += "\n\n[Memory System: this is a lot for one helper. Build it part by part, run each part before the next, and report honestly which parts are not finished.]"
          }
        }
        if (a.subagent_type === "builder" && !TRY_FIRST_RE.test(a.prompt)) a.prompt += wishesNote()
        if (a.subagent_type === "checker" && !a.prompt.includes(CHECKER_NOTE)) { try { a.prompt += checkerNote(st) } catch (e) { log("checker note failed: " + e) } }
      }
      if (!a || typeof a.command !== "string") return
      if (input.tool === "bash") giveTime(a)
      const why = browserMisuse(a.command, dir)
      if (why) {
        log(`blocked a command: ${oneLine(a.command, 200)}`)
        throw new Error(`Blocked by the Memory System: ${why} To check a web page, use the page_check tool (one run per fix; it closes its browser itself). How a page LOOKS is for the user to judge: ask them to open it.`)
      }
      const userWords = `${loadTasks(project).request}\n${(loadTasks(project).later || []).map(itemText).join("\n")}\n${(st && !isHelperSession(st) && st.request) || ""}`
      const taken = takesOverInput(a.command, a.workdir || dir, userWords)
      if (taken) {
        log(`refused a command that uses the user's mouse, keyboard or screen: ${oneLine(a.command, 200)}`)
        throw new Error(`Refused by the Memory System: ${taken} moves the real mouse, types on the real keyboard or changes the screen mode, on the computer the user is using. ` +
          "Test another way: the program's own test switch or log, calling its code directly, window messages sent to your own program's window, or for a web page page_check. " +
          "If only real input can prove it, do not work around this: tell the user what will happen and for how long, and ask them to reply \"you may use my mouse and keyboard\".")
      }
      let foreign = ""
      try { foreign = await stopsForeign(a.command, { kilo: process.pid, windows: cmdWindows, folder: project.dir }, `${loadTasks(project).request}\n${(st && st.request) || ""}`) }
      catch (e) { log("could not check whose program a command stops: " + e) }
      if (foreign) {
        log(`refused a command that stops other programs: ${oneLine(a.command, 200)}`)
        throw new Error(`Refused by the Memory System: ${foreign}`)
      }
      endWindow(input)                                     // a command that was aborted never reported its end
      cmdWindows.push({ chat: input.sessionID, from: Date.now(), to: 0 })
      if (cmdWindows.length > 400) cmdWindows.shift()
    },

    "tool.execute.after": safe("tool.execute.after", async (input, output) => {
      if (input.args && typeof input.args.command === "string") endWindow(input)
      if (input.tool === "bash") await commandEnded(input, /<(?:shell_|bash_)?metadata>[\s\S]*(?:terminated command|User aborted)/i.test(String((output && output.output) || "").slice(-800)))
      if (input.tool === "bash" && input.args && output) noteKilled(input.args, output)
      const helperChat = input.sessionID && sessions.has(input.sessionID) && isHelperSession(S(input.sessionID))
      const cap = helperChat ? HELPER_TOOL_OUTPUT : MAX_ONE_TOOL_OUTPUT
      if (input.tool !== "task" && output && typeof output.output === "string" && output.output.length > cap) {
        if (input.tool === "read") {
          const shown = output.output.slice(0, cap)
          const lastLine = (shown.match(/(?:^|\n)\s*(\d+): [^\n]*\n?[^\n]*$/) || [])[1]
          output.output = shown + `\n...[rest of this file cut to protect the chat's memory${lastLine ? ` - read on from line ${lastLine} with an offset, or grep for what you need` : " - read the rest in smaller parts (offset and limit)"}]`
        } else {
          // keep the start and the end: test summaries and errors are at the end
          output.output = output.output.slice(0, Math.floor(cap * 0.4)) +
            "\n...[middle of this output cut to protect the chat's memory - ask for a smaller part (a line range, a narrower search, | Select-Object -Last 30)]...\n" +
            output.output.slice(-Math.floor(cap * 0.55))
        }
      }
      if (input.sessionID && sessions.has(input.sessionID)) {
        const s = S(input.sessionID)
        s.toolsSinceCompact = (s.toolsSinceCompact || 0) + 1
        s.toolsTotal = (s.toolsTotal || 0) + 1
        const ranSomething = input.tool === "bash" && recordCommand(s, input.args, output)
        s.lookups = ranSomething || EDIT_TOOLS.has(input.tool) ? 0 : (s.lookups || 0) + 1
        if (EDIT_TOOLS.has(input.tool)) { s.lastEditAt = s.toolsTotal; s.repaired = true }
        if (input.tool === "tasks") s.tasksTouched = true
        // A builder that only looks around runs out of steps with nothing to show (seen: 50 steps of reading,
        // then the same again after a re-send). Remind it, inside its own chat, to start changing things.
        if (ranSomething && helperChat) saveProgress(input.sessionID)
        const late = lateNudge(s)
        if (late && output && typeof output.output === "string") { output.output += late; log("nothing of the result exists yet after many steps: asked for a first simple version") }
        const nudge = noChangeNudge(s, input.sessionID, input.tool)
        if (nudge && output && typeof output.output === "string") { output.output += nudge; log(`builder kept looking without changing anything (${s.toolsTotal} tool calls): reminded it`) }
      }
      if (input.tool === "task" && input.args) {
        const agent = String(input.args.subagent_type || "helper")
        helpersUsed.push(agent)
        const out = (output && output.output) || ""
        const running = (output && output.metadata && /running/i.test(String(output.metadata.state || ""))) || /background task (started|is running)|task_id.*running/i.test(out.slice(0, 400))
        if (running) {                                   // a placeholder, not the real result: don't save it as a report
          if (input.sessionID && sessions.has(input.sessionID)) S(input.sessionID).waitingBg = Date.now()
          log("a helper was started in the background (the real result will not be saved as a report)")
        } else {
          const kid = (out.match(/<task id="(ses_[^"]+)"/) || [])[1] || (output && output.metadata && (output.metadata.sessionId || output.metadata.sessionID)) || ""
          const facts = agent === "builder" && kid ? helperFacts(kid) : ""
          const empty = !out.replace(/<[^>]*>/g, "").trim()
          const lastWords = empty && kid && sessions.has(kid) ? oneLine(S(kid).lastText, 600) : ""
          const recorded = (empty ? "\n\n[Memory System: this helper stopped WITHOUT a report." + (lastWords ? ` The last thing it wrote: "${lastWords}"` : "") +
            " Its work so far is still there: check the state, then send a fresh helper with only what is left.]" : "") +
            (facts ? "\n\n[Memory System - recorded while this builder worked. Where its report says something else, this is right:\n" + facts + "]" : "")
          if (kid && !empty) dropProgress(kid)
          else if (kid) helperStopped(kid)
          const file = saveReport(agent, input.args.prompt || input.args.description || "", out + recorded)
          const unproven = noteHelperOnTask(agent, out, kid ? sessionEdits.get(kid) : undefined, input.args.prompt)
          if (agent === "builder" && NO_EDIT_RE.test(out) && output && typeof output.output === "string") {
            log("SETUP FAULT: a builder reported it had no edit/write tool")
            output.output += "\n\n[Memory System: this builder had NO edit tool - that is a setup fault, not a code problem. " +
              "Stop and tell the user: \"The helpers can't edit files - run Install or Repair.bat, then try again.\" Do not send more builders.]"
          }
          // Long reports fill the coordinator's chat and cause compactions: it sees the start and the end.
          if (output && typeof output.output === "string" && out.length > TASK_RESULT_MAX) {
            output.output = out.slice(0, TASK_RESULT_MAX - 900) +
              `\n...[the middle of this report was left out to keep the chat small - the full report is saved in ${win(file)}; read it only if you need it]...\n` +
              out.slice(-700)
          }
          if (recorded && output && typeof output.output === "string") output.output += recorded
          const warn = (agent === "builder" || agent === "checker") ? reportWarnings(agent, out) : ""
          if (unproven && output && typeof output.output === "string") { output.output += unproven; log("a checker report left something unproven: told the coordinator") }
          if (warn && output && typeof output.output === "string") { output.output += warn; log(`warning words in a ${agent} report`) }
        }
      }
      if (!EDIT_TOOLS.has(input.tool)) return
      const a = input.args || {}
      const f = a.filePath || a.file_path || a.path || a.file
      if (!f || typeof f !== "string") return
      const abs = normDir(path.isAbsolute(f) ? f : path.join(dir, f))
      if (abs.toLowerCase().startsWith(normDir(MEM).toLowerCase())) { touchMemory(); return }
      if (input.sessionID) {
        if (!sessionEdits.has(input.sessionID)) sessionEdits.set(input.sessionID, new Set())
        sessionEdits.get(input.sessionID).add(abs)
        if (sessions.has(input.sessionID)) saveProgress(input.sessionID)
      }
      const rel = path.relative(normDir(dir), abs).replace(/\\/g, "/")
      changedFiles.add(rel && !rel.startsWith("..") ? rel : win(abs))
    }),

    "experimental.text.complete": safe("text.complete", async (input, output) => {
      const s = S(input.sessionID)
      if (s.compacting) {
        s.summary = output.text
        if (isHelperSession(s)) { s.notes = []; keepNote(s, "(summary of its work so far) ", String(output.text || "").slice(0, NOTES_MAX - 1500)); saveProgress(input.sessionID) }
        return
      }
      if (output.text && output.text.trim()) s.lastText = output.text
      if (isHelperSession(s)) { keepNote(s, "", clipMiddle(output.text, 1500)); saveProgress(input.sessionID) }
    }),

    "experimental.session.compacting": safe("compacting", async (input, output) => {
      const s = S(input.sessionID)
      s.compacting = true
      s.summary = ""
      s.thinkCut = ""
      s.trimCut = ""
      s.bareCut = ""
      s.holdCuts = false
      s.cutMoves = []
      // Replace Kilo's long built-in summary format ("Objective / Work State / Next Move / Relevant Files"):
      // it is shown in the chat every time and filled the window again. Ours is short.
      // A helper needs other things kept than the main chat: its findings, exact places and what it has changed.
      const rules = (isHelperSession(s) && read(HOME + "/system/rules/compaction-helper.md")) || read(HOME + "/system/rules/compaction.md")
      if (rules) output.prompt = rules
    }),

    event: safe("event", async ({ event }) => {
      const t = event && event.type
      if (t === "message.part.updated") {                // a command that ended in an error never reaches "tool.execute.after"
        const p = event.properties && event.properties.part
        if (!p || p.type !== "tool" || !p.state || p.state.status !== "error" || !numbered.has(callKey(p))) return
        endWindow({ sessionID: p.sessionID })
        if (ranIntoLimit(p.state)) rememberKilled((p.state.input || {}).command, commandLimit(p.state.input))
        await commandEnded(p, true)
        return
      }
      const id = event && event.properties && (event.properties.sessionID || (event.properties.info && (event.properties.info.sessionID || event.properties.info.id)))
      if (!id) return
      if (process.env.MEMORY_DEBUG_EVENTS && /error|message\.updated/.test(t)) log("EVENT " + t + " " + JSON.stringify(event.properties).slice(0, 1200))
      if (t === "session.compacted") {
        const s = S(id)
        if (!isHelperSession(s)) {
          let summary = s.summary
          if (!summary) summary = await findSummary(ctx, id)
          // A full summary is always saved. (After a Kilo restart the tool count starts again at 0, and run 1's
          // newest summary was dropped for a stale one that said finished modules were "never compiled".)
          const full = /## Goal/.test(summary || "") && /## Next step/.test(summary || "") && (summary || "").length >= 400
          if (!full && (s.toolsTotal || 0) < 3 && fs.existsSync(project.handoff)) log("compaction in a chat that had done no real work - kept the previous summary")
          else saveHandoff(summary)
        }
        s.compacting = false
        s.summary = ""
        s.snapshot = ""
        s.compactedRun = true; s.summarised = true
        s.toolsSinceCompact = 0
        return
      }
      if (t === "message.updated") {
        const info = event.properties.info || {}
        if (info.summary) { if (info.finish === "length" && !S(id).summaryCut) { S(id).summaryCut = true; log("a summary ran out of space before it was finished: Kilo tries again") } else if (info.finish === "stop") S(id).summaryCut = false }
        else if (info.role === "assistant" && info.finish === "length" && info.time && info.time.completed && !S(id).thoughtTooLong) {
          S(id).thoughtTooLong = true; log("model ran out of output while thinking")
        }
        if (info.role === "assistant" && info.error) {
          const err = JSON.stringify(info.error)
          if (/abort/i.test(err)) helperStopped(id)
          if (/OutputLength/i.test(err) && !S(id).thoughtTooLong) { S(id).thoughtTooLong = true; log("model ran out of output while thinking") }
        }
        return
      }
      if (t === "todo.updated") { S(id).todos = event.properties.todos || []; return }
      if (t === "session.error") {
        const err = JSON.stringify(event.properties.error || "")
        if (/abort/i.test(err)) helperStopped(id)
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
            try { await nudge(id, why === "long" ? "ran out of output while thinking" : why, kind); return } catch (e) { s.nudgePending = false; log("nudge failed: " + e) }
          }
          writeJournal(id)
        } finally { s.idleBusy = false }
      }
    }),
  }

  // ---- warning words in a helper's report: quoted back to the coordinator so a small model can't skim past them
  function reportWarnings(agent, report) {
    const text = String(report || "")
    const found = []
    for (const m of text.matchAll(WARN_RE)) {
      const at = m.index || 0
      const line = text.slice(Math.max(0, text.lastIndexOf("\n", at) + 1), (text.indexOf("\n", at) + 1 || text.length + 1) - 1).trim()
      const q = oneLine(line, 180)
      if (/^[#*\s-]*[\w /]{0,30}:?\**$/.test(q)) continue          // just a heading such as "Unfinished / uncertain:"
      if (q && !found.includes(q)) found.push(q)
      if (found.length >= 5) break
    }
    if (!found.length) return ""
    const excuse = agent === "checker" && /\bPASS\b/.test(text) && EXCUSE_RE.test(text)
    return "\n\n[Memory System - warning words in this report. Read each one against the user's words:\n" +
      found.map((q) => "  - \"" + q + "\"").join("\n") + "\n" +
      (excuse
        ? "This checker PASS excuses a problem (\"by design\" / \"intended\"), so it does NOT count as a PASS. The user's words decide what is right, " +
          "not the builder's notes. Send a builder to fix it (with these lines as PROBLEMS TO FIX) or, if it truly is what the user asked for, send the checker again and say why.]"
        : "Each one is either a real gap (send the builder back, or add a task) or harmless (say why in one line). Never accept \"by design\" for something the user's words rule out.]")
  }

  // ---- "it can't be done" needs a recorded try
  function unprovenCant(brief) {
    const flat = (x) => String(x || "").replace(/\s+/g, " ").replace(/\\/g, "/").trim().toLowerCase()
    const asked = flat(loadTasks(project).request)
    const lines = String(brief || "").split(/\n|(?<=[.;!?])\s+/)
    const claim = lines.find((l) => {
      const m = l.match(CANT_RE)
      return m && INSTEAD_RE.test(l) && !UNSURE_RE.test(l.slice(0, m.index)) && !asked.includes(flat(l))
    })
    if (!claim) return ""
    // A TRIED line counts when a helper really ran that command (this session's record, or a saved report after a restart).
    const tried = [...String(brief).matchAll(/\bTRIED:\s*`([^`\n]{4,})`/gi)].map((m) => flat(m[1]).slice(0, 60))
    if (!tried.length) return claim
    const ran = [...sessions.values()].flatMap((x) => (x.ran || []).map((r) => flat(r.command)))
    const saved = () => { try { return fs.readdirSync(project.reports).slice(-20).map((f) => flat(read(`${project.reports}/${f}`))).join("\n") } catch { return "" } }
    return tried.some((c) => ran.some((r) => r.includes(c)) || saved().includes(c)) ? "" : claim
  }

  // ---- before the first builder of a big job: was anything that is already here ever built or run?
  function nothingTried(brief) {
    const t = loadTasks(project)
    if (t.tried || t.tries || (!t.tryAsked && t.items.some((i) => i.built || i.status === "done"))) return false    // a try that ran nothing is no try
    return TRY_FIRST_RE.test(String(brief || "")) ? hasOriginal(t) : needsTry(t, brief)
  }
  function replaces(text) { return String(text || "").split(/\n|(?<=[.;!?])\s+/).filter((l) => { const m = l.match(REMAKE_RE); return m && !NOT_REPLACE_RE.test(l.slice(0, m.index)) }) }
  function hasOriginal(t) { return t.items.length >= CHECKED_JOB_SIZE && projectSize(project.dir).code }
  // A big folder that nobody has run yet: the first builder is asked to run it once before changing it (never refused).
  function neverRun() {
    const t = loadTasks(project)
    if (t.tried || t.tries || t.items.length < CHECKED_JOB_SIZE || t.items.some((i) => i.built || i.status === "done")) return false
    const { files, code } = projectSize(project.dir)
    return code && files > BIG_FILES
  }
  function needsTry(t, brief) {
    if (t.items.length < CHECKED_JOB_SIZE || !replaces(brief).length) return false
    // "Rewrite this program in ..." or "make a new app" in the user's own words is their choice. "You may rewrite it" is not.
    if (replaces(t.request).some((l) => !MAY_RE.test(l))) return false
    return projectSize(project.dir).code
  }

  // The original was run, failed, and nobody repaired anything: asked about once per list, then the choice is free.
  function shallowTry(brief) {
    const t = loadTasks(project), n = t.tries
    if (t.tried || !n || !n.bad || t.shallowAsked || TRY_FIRST_RE.test(String(brief || ""))) return null
    if (!t.tryAsked && t.items.some((i) => i.built || i.status === "done")) return null
    if (!needsTry(t, brief)) return null
    t.shallowAsked = true
    saveTasks(project, t)
    return n
  }

  // ---- whose program is it: a chat's command is over
  function endWindow(input) { for (const w of cmdWindows) if (!w.to && w.chat === input.sessionID) w.to = Date.now() }

  // ---- the user's words that no task holds go to the builder directly (seen: 12 of them listed, none became a task)
  function wishesNote() {
    const t = loadTasks(project)
    if (!t.items.some((i) => i.status !== "done")) return ""
    const loose = looseWishes(t)
    return loose.length ? "\n\n[Memory System - the user also wrote this, and no task covers it. Keep to it where it touches your part:\n" + clip(loose.map((l) => "- " + oneLine(l, 240)).join("\n"), 2400, project.tasksView) + "]" : ""
  }

  // ---- a big job goes to the builders in parts
  function batchTooBig(brief) {
    const open = loadTasks(project).items.filter((i) => i.status === "todo" || i.status === "doing")
    if (open.length <= MAX_BATCH) return {}
    const named = new Set()
    for (const m of String(brief || "").matchAll(/\bT(\d{1,3})(?:\s*(?:-|\u2013|to)\s*T?(\d{1,3})\b)?/g)) {
      const from = +m[1], to = m[2] ? +m[2] : from
      for (let n = from; n <= to && n < from + 100; n++) named.add(n)
    }
    // Fixing what is already built is not a new batch: only tasks no builder has worked on count.
    // A brief that names no task is measured by what it asks for. (Seen: a whole program in one brief, without a single number.)
    const asks = named.size ? null : wishWords(brief)
    const covers = (i) => { const w = [...wishWords(i.text)]; return !!asks && w.length >= 2 && w.filter((x) => asks.has(x)).length >= w.length / 2 }
    const batch = open.filter((i) => !i.built && (i.status === "doing" || named.has(i.id) || covers(i)))
    if (batch.length <= MAX_BATCH) return {}
    const { files, code } = projectSize(project.dir)
    if (code && files <= BIG_FILES) return {}
    const short = batch.length <= 2 * MAX_BATCH && String(loadTasks(project).request || "").length < SHORT_REQUEST
    return { short, why: `this brief gives one builder ${batch.length} tasks at once (${batch.map((i) => "T" + i.id).join(", ")}), and this is a big job (${code ? `more than ${BIG_FILES} files` : "a new program, nothing is built yet"}).` }
  }

  // ---- the checker works from the user's own words, not from the coordinator's shortened version
  function keepLaterWords(text) {                        // "skip the long test", said after the request, counts too
    const t = loadTasks(project)
    if (!t.request || t.request === text || !t.items.some((i) => i.status !== "done")) return
    t.later = (t.later || []).concat({ at: stamp(), text: clipMiddle(text, 600) }).slice(-6)
    saveTasks(project, t)
  }
  function checkerNote(st) {
    const t = loadTasks(project)
    const open = t.items.some((i) => i.status !== "done")
    const words = (open && t.request) || (st && st.request) || ""
    const later = open && t.request ? t.later || [] : []
    const doing = t.items.filter((i) => i.status === "doing"), loose = open ? looseWishes(t).slice(0, 10) : []
    return `\n\n${CHECKER_NOTE}\n` +
      (words ? "The user's own request, word for word. It outranks everything above: where the brief is shorter or softer, these words decide. " +
        "Check the part this brief is about, and report anything the result breaks or leaves out.\n<user-request>\n" + clip(words, LIMIT.request, project.tasksView) + "\n</user-request>\n" : "") +
      (later.length ? "What the user said later (newest last, the newest wins):\n" + later.map((x) => `- ${x.at}: ${x.text}`).join("\n") + "\n" : "") +
      (changedFiles.size ? "Files changed so far (recorded): " + [...changedFiles].slice(-30).join(", ") + "\n" : "") +
      "\nYour report must also contain these lines:\n" +
      (doing.length > 1 ? "One line for EACH task, starting with its number, then OK, FAIL or NOT CHECKED, then your own proof. For example \"T9: OK - <proof>\". The tasks:\n" +
        doing.map((i) => `- T${i.id} ${oneLine(i.text, 160)}`).join("\n") + "\n" : "") +
      "LIKE THE USER: <how you used the finished result the way the user will - a page or program: start it the normal way, then click and type; a script or command: run it on real input; a library or service: call it from outside - and what happened>\n" +
      "A test mode, script or screenshot option the builder wrote does not count for that line. If you really can't, write: LIKE THE USER: not possible - <why>\n" +
      // (Seen: a result ignored "use the files in ..." from the text around the goals, and two checkers did not mention it.)
      (loose.length ? "ALSO ASKED: the user wrote this too and no task covers it. Name every line the finished result does not keep to (or write: all kept):\n" +
        loose.map((l) => "- " + oneLine(l, 200)).join("\n") + "\n" : "")
  }

  // ---- which helper last touched the task that is in progress (for the "checked before done" rule)
  // Returns a note for the coordinator when a checker's report leaves something unproven.
  function noteHelperOnTask(agent, report, edits, brief) {
    if (agent !== "builder" && agent !== "checker") return ""
    // A builder that only wrote notes or reports (.md/.txt) leaves the code as the checker saw it.
    if (agent === "builder" && edits && edits.size && [...edits].every((f) => DOC_FILE_RE.test(f))) {
      log(`a builder changed only notes/reports (${[...edits].map((f) => path.basename(f)).join(", ")}): earlier checker PASS kept`)
      return ""
    }
    const t = loadTasks(project)
    const doing = t.items.filter((i) => i.status === "doing")
    const text = String(report || "")
    if (agent === "builder") {
      if (!doing.length) return ""
      if (TRY_FIRST_RE.test(String(brief || "")) && !(edits && edits.size)) return ""        // it tried the original, it built no task
      for (const item of doing) { item.built = (item.built || 0) + 1; item.checked = false }
      saveTasks(project, t)
      return ""
    }
    let verdict = (text.match(/\b(PASS|FAIL)\b/) || [])[1] || ""
    if (verdict === "PASS" && EXCUSE_RE.test(text)) verdict = "EXCUSED"
    if (!String(brief || "").includes(CHECKER_NOTE)) {   // it was not asked for the extra lines
      for (const item of doing) item.checked = verdict === "PASS"
      if (doing.length) saveTasks(project, t)
      return ""
    }
    // One PASS used to tick off every task in progress. Now each task needs its own line. Missing lines are asked for
    // once; a model that still leaves them out is not blocked for ever: then the overall verdict counts, with a warning.
    const said = (id) => {
      const m = text.match(new RegExp(`^[\\s>*|#-]*T${id}\\b[\\s*|]*[:|\\-\\u2013\\u2014]*[\\s*|]*(OK|PASS(?:ED)?|FAIL(?:ED)?|NOT[ -]CHECKED|MISSING|WRONG|PARTIAL\\w*|NOT[ -]DONE)\\b(?!\\s*(?:[|/,]|or\\b)\\s*(?:FAIL|NOT))`, "im"))
      return m ? (/^(ok|pass)/i.test(m[1]) ? "ok" : "no") : ""
    }
    const user = ((text.match(/LIKE THE USER\W{0,6}([^\n]*)/i) || [])[1] || "").trim()
    const used = user.length >= 15 && !user.startsWith("<")
    const unnamed = [], again = !!t.askedAgain
    for (const item of doing) {
      const line = said(item.id)
      if (!line && doing.length > 1) unnamed.push("T" + item.id)
      item.checked = verdict !== "EXCUSED" && (line ? line === "ok" : verdict === "PASS" && (doing.length === 1 || again)) && (used || again)
    }
    const claimsOk = verdict === "PASS" || doing.some((i) => said(i.id) === "ok")
    const gaps = claimsOk && verdict !== "EXCUSED" && (unnamed.length > 0 || !used)
    t.askedAgain = gaps && !again
    if (doing.length) saveTasks(project, t)
    const notes = []
    if (unnamed.length && claimsOk) notes.push(`It gives no result of its own for ${unnamed.join(", ")}.`)
    if (!used && claimsOk) notes.push("It does not say how the checker used the result the way the user will (the LIKE THE USER line).")
    if (gaps) notes.push(again || !doing.length ? "Tell the user plainly that this part was not checked." : "So it does not count yet: send the checker once more for exactly that.")
    else if (/^\W*not possible/i.test(user) && claimsOk) notes.push(`Nobody has used the result the way the user will ("${oneLine(user, 160)}"). Say so in your final report.`)
    return notes.length ? "\n\n[Memory System - " + notes.join(" ") + "]" : ""
  }

  // ---- tool definitions
  function makeTools(tool, p, touched) {
    const z = tool.schema
    // The memory block in the system prompt is NOT rebuilt when tasks or memory change mid-chat: the tool's
    // own answer already shows the new state, and changing the system prompt makes the model server re-read
    // the whole chat (tens of thousands of tokens) on the next step. It is rebuilt after a compaction.
    const refresh = (_ctxT) => {}
    return {
      tasks: tool({
        description: "The project's persistent task list (survives closing the chat, compaction and model switches). " +
          "start: save the user's request word for word and turn EVERY requirement into a task (use the user's own words). " +
          "add: add tasks. update: change the status (todo, doing, done, blocked) of one task (id) or several at once (ids) with a short note (done needs evidence: what you ran and what came out). " +
          "show: the full list. clear_done: archive finished tasks.",
        args: {
          action: z.enum(["start", "add", "update", "show", "clear_done"]),
          request: z.string().optional().describe("start only: the user's request, word for word"),
          items: z.array(z.string()).optional().describe("start/add: one short task per requirement, as plain sentences (not JSON)"),
          id: z.number().optional().describe("update: task number, e.g. 3 for T3"),
          ids: z.array(z.number()).optional().describe("update: several task numbers that get the same status and note, e.g. [1,2,3]"),
          status: z.enum(["todo", "doing", "done", "blocked"]).optional(),
          note: z.string().optional().describe("update: short note - evidence for done, reason for blocked"),
        },
        async execute(args, ctxT) {
          const t = loadTasks(p)
          let msg = ""
          if (args.action === "start") {
            // "Word for word" in the model's hands became a summary: Blitzkrieg run 1 saved a 594-character
            // paraphrase of a 2,300-character request, losing its numbered goals and its STATUS.md rules, and
            // every later compaction worked from that. When the user's own message is at hand, save that.
            const typed = String((ctxT && ctxT.sessionID && sessions.has(ctxT.sessionID) && S(ctxT.sessionID).request) || "").trim()
            const flat = (x) => String(x || "").replace(/\s+/g, " ").trim().toLowerCase()
            const given = args.request
            if (args.request && typed.length >= 200 && !flat(typed).includes(flat(args.request))) args.request = typed
            // The same request started again (after a compaction or "resume"): keep the list as it is.
            if (args.request && t.items.length && [t.request, t.requestGiven].some((x) => x && taskKey(args.request) === taskKey(x))) {
              return "This request is already saved with its tasks - nothing was added. Carry on with the open tasks.\n\n" + renderTasks(p, t, false)
            }
            const open = t.items.filter((i) => i.status !== "done")
            if (open.length && args.request) msg += `Note: ${open.length} earlier task(s) were still open and are kept.\n`
            if (args.request) { t.request = args.request.trim(); t.requestGiven = given !== args.request ? given : ""; t.requestAt = stamp(); t.later = []; t.wishesAsked = false }
          }
          if (args.action === "start" || args.action === "add") {
            const added = [], skipped = []
            for (const text of (args.items || []).map(itemText).filter(Boolean)) {
              const k = taskKey(text)
              const twin = t.items.find((i) => i.status !== "done" && taskKey(i.text) === k)
              if (twin || !k) { if (twin) skipped.push("T" + twin.id); continue }
              const item = { id: t.next++, text: oneLine(text, 300), status: "todo", attempts: 0, note: "", at: stamp() }
              t.items.push(item); added.push("T" + item.id)
            }
            msg += added.length ? `Added ${added.join(", ")}.` : "No new tasks added."
            const loose = looseWishes(t)
            if (loose.length) msg += "\nThese parts of the user's request are in no task yet:\n" + loose.map((l) => "- " + oneLine(l, 220)).join("\n") +
              "\nAdd a task (action add, the user's own words) for each one that asks for something. Background needs no task; a limit (\"never ...\") goes into every brief."
            if (skipped.length) msg += ` Already on the list (not added again): ${skipped.join(", ")}.`
          } else if (args.action === "update") {
            const ids = [...new Set((args.ids && args.ids.length ? args.ids : [args.id]).map(Number))]
            const items = ids.map((id) => t.items.find((i) => i.id === id))
            if (items.includes(undefined)) return `There is no task ${ids.filter((_, n) => !items[n]).map((id) => "T" + id).join(", ")}. Use action "show" to see the list.`
            if (!args.status) return "Give a status: todo, doing, done or blocked."
            const names = (l) => l.map((i) => "T" + i.id).join(", ")
            const stuck = []
            if (args.status === "doing") for (const item of items.filter((i) => i.status !== "doing")) {
              item.attempts = (item.attempts || 0) + 1
              if (item.attempts <= MAX_ATTEMPTS) continue
              const why = item.note
              item.status = "blocked"
              addLine(p.lessons, `# Lessons: ${p.name}\n(newest last - what failed and why, so it is not repeated)`,
                `- ${today()}: "${oneLine(item.text, 150)}" failed ${MAX_ATTEMPTS} times${why ? `; last note: ${oneLine(why, 220)}` : ""}`, 60)
              item.note = `tried ${MAX_ATTEMPTS} times without passing - needs the user's decision`
              stuck.push(item)
            }
            if (args.status === "done" && !(args.note || "").trim()) return "To mark a task done, add a note with the evidence (for example: 'ran it with the user's example: prints 12.50')."
            // A part of a bigger job that a builder made was not seen by the main chat: it needs a checker PASS after the last builder.
            const unseen = args.status === "done" && t.items.length >= CHECKED_JOB_SIZE ? items.filter((i) => i.built && !i.checked) : []
            if (unseen.length) {
              return `${names(unseen)} was made by a builder and no checker PASS came after it, so it is not marked done. ` +
                "Send the checker first: the user's words for this part, the files, how to run it and what has been proven so far."
            }
            const last = args.status === "done" && !t.items.some((i) => !items.includes(i) && (i.status === "todo" || i.status === "doing"))
            // Before the last task is closed: wishes that never became a task are shown once more.
            if (last && !t.wishesAsked) {
              const loose = looseWishes(t)
              if (loose.length) {
                t.wishesAsked = true
                saveTasks(p, t)
                return `Not marked done yet: ${names(items)} would close the list (the last open task), but these parts of the user's request are in no task:\n` + loose.map((l) => "- " + oneLine(l, 220)).join("\n") +
                  "\nCompare each with the result. Not done or not checked: add a task for it now. If all are met or only background, mark it done again and it is accepted. Tell the user about any you leave out."
              }
            }
            const moved = items.filter((i) => !stuck.includes(i))
            for (const item of moved) {
              item.status = args.status
              if (args.note !== undefined) item.note = oneLine(args.note, 300)
              item.at = stamp()
            }
            const left = t.items.filter((i) => i.status === "todo" || i.status === "doing").length
            if (moved.length) msg = `${names(moved)} ${moved.length > 1 ? "are" : "is"} now ${args.status}. `
            if (stuck.length) msg += `${names(stuck)} ${stuck.length > 1 ? "have" : "has"} already been tried ${MAX_ATTEMPTS} times and is now BLOCKED. Do not try again. ` +
              "Tell the user in plain words what keeps failing and offer 2-3 options to choose from. "
            msg += left ? `${left} task(s) still open.` : "No open tasks left."
            // The last look, against the user's own words: "finished" was said too early in one of five test jobs, with and without a checker.
            if (last && t.request) {
              saveTasks(p, t); autoProjectMemory(p, t); saveTasks(p, t); touched()
              return msg + "\n\nBefore you answer: go through the user's words below once more, sentence by sentence, and the rules in the project's own documents. " +
                "For each: which command or look proved it? Not proven: prove it now. Wrong or missing: fix it now. What stays open, you tell the user.\n<user-request>\n" + clip(t.request, LIMIT.request, p.tasksView) + "\n</user-request>" +
                ((t.later || []).length ? "\nSaid later (the newest wins):\n" + t.later.map((x) => "- " + x.text).join("\n") : "")
            }
          } else if (args.action === "clear_done") {
            const done = t.items.filter((i) => i.status === "done")
            if (done.length) append(p.folder + "/tasks-done.md", done.map((i) => `- [x] ${i.at} T${i.id} ${i.text} -- ${i.note}`).join("\n") + "\n")
            t.items = t.items.filter((i) => i.status !== "done")
            if (!t.items.length) { t.request = ""; t.requestAt = ""; t.later = [] }
            msg = `Archived ${done.length} finished task(s).`
          }
          if (args.action !== "show") autoProjectMemory(p, t)
          saveTasks(p, t)
          if (args.action !== "show") { refresh(ctxT); touched() }
          return (msg ? msg + "\n\n" : "") + renderTasks(p, t, args.action === "show", args.action !== "show")   // the request is not repeated in every answer
        },
      }),

      memory: tool({
        description: "Permanent memory. save: remember something lasting. kind = me (about the user: preferences, hardware, how they like to work), " +
          "goal / status / next (replace that part of the project summary), decision (a choice made and WHY), lesson (something that failed and why, so it is never repeated), fact (a lasting project fact). " +
          "Set sure=false if it is your guess rather than confirmed. forget: remove memory lines containing some text. show: what is stored and how big it is. " +
          "Never save passwords or keys.",
        args: {
          action: z.enum(["save", "forget", "show"]),
          kind: z.enum(["me", "goal", "status", "next", "decision", "lesson", "fact"]).optional(),
          text: z.string().optional(),
          sure: z.boolean().optional().describe("false if this is a guess, not confirmed (default true)"),
        },
        async execute(args, ctxT) {
          const text = (args.text || "").trim()
          if (args.action === "show") {
            const files = [MEM + "/about-me.md", p.memory, p.decisions, p.lessons, p.tasksView, p.journal]
            const rows = files.map((f) => { const n = read(f).length; return `- ${win(f)}: ${n} characters (about ${Math.round(n / CHARS_PER_TOKEN)} tokens)` })
            const loaded = memoryBlock(p, false).length
            return `Memory loaded into each chat: about ${Math.round(loaded / CHARS_PER_TOKEN)} tokens (model window: ${windowTokens()} tokens).\n${rows.join("\n")}\n` +
              `Helper reports: ${fs.existsSync(p.reports) ? fs.readdirSync(p.reports).length : 0}. Backup to GitHub: ${ghEnabled() ? "on (memory folder only)" : "off"}.`
          }
          if (!text) return "Give the text."
          if (looksSecret(text)) return "Not saved: that looks like a password or key. Never store secrets in memory."
          if (args.action === "forget") {
            if (text.length < 4) return "Give at least 4 characters of the text to forget."
            const removed = []
            for (const f of [MEM + "/about-me.md", p.memory, p.decisions, p.lessons]) {
              const lines = read(f).split("\n")
              const keep = lines.filter((l) => { const hit = /^\s*-\s/.test(l) && l.toLowerCase().includes(text.toLowerCase()); if (hit) removed.push(l.trim()); return !hit })
              if (keep.length !== lines.length) write(f, keep.join("\n"))
            }
            refresh(ctxT); touched()
            return removed.length ? `Forgot ${removed.length} line(s):\n${removed.join("\n")}` : `Nothing in memory contains "${text}".`
          }
          const tag = args.sure === false ? " (guess)" : ""
          const line = `- ${today()}: ${oneLine(text, 400)}${tag}`
          let where = ""
          if (args.kind === "me") { setSection(MEM + "/about-me.md", "Saved by the AI", line, "add"); where = "about-me.md" }
          else if (["goal", "status", "next"].includes(args.kind)) { setSection(p.memory, SECTION[args.kind], text + tag, "replace"); where = `project memory (${SECTION[args.kind]})` }
          else if (args.kind === "decision") { addLine(p.decisions, `# Decisions: ${p.name}\n(newest last - why things are the way they are)`, line, 60); where = "decisions.md" }
          else if (args.kind === "lesson") { addLine(p.lessons, `# Lessons: ${p.name}\n(newest last - what failed and why, so it is not repeated)`, line, 60); where = "lessons.md" }
          else if (args.kind === "fact") { setSection(p.memory, SECTION.fact, line, "add"); where = "project memory (Facts)" }
          else return "Give a kind: me, goal, status, next, decision, lesson or fact."
          refresh(ctxT); touched()
          return `Saved to ${where}.`
        },
      }),

      page_check: tool({
        description: "Open a web page (an .html file or a URL) in a hidden browser and report: did it load, uncaught errors, console errors, " +
          "failed downloads, and the results of your JavaScript checks. The browser is always closed afterwards. This is the ONLY way to run a " +
          "browser; use it after the syntax check passes. With `screenshot` you can look at the page afterwards.",
        args: {
          target: z.string().describe("full path of the .html file, or a URL"),
          wait: z.number().optional().describe("seconds to let the page run after loading (default 10, at most 1800: use a long one only when the task is that it keeps running)"),
          until: z.string().optional().describe("instead of wait: JavaScript that becomes true when the page is ready, e.g. window.ready === true"),
          checks: z.array(z.string()).optional().describe("JavaScript expressions to evaluate at the end, one after the other, e.g. document.querySelectorAll('.card').length. Return only the values you need, a long answer is cut. " +
            "Like a real user (real mouse and keys): await click('button.add'), await type('#name', 'Ann') (replaces what is in the field), await press('Enter'). A check that is just reload() loads the page again, for example to see that data was kept."),
          size: z.string().optional().describe("window size, e.g. 375x700 for a phone (default 800x450)"),
          limit: z.number().optional().describe("seconds the whole run may take (default 90, or longer when wait is longer; at most 1800). Raise it when your checks themselves take long."),
          screenshot: z.string().optional().describe("path for a .png - only if someone will really look at it"),
        },
        async execute(args) {
          let target = realPath(String(args.target || "").trim())
          if (!target) return "Give the target: a file path or a URL."
          if (!/^[a-z][a-z0-9+.-]*:/i.test(target) || /^[a-z]:[\\/]/i.test(target)) target = path.resolve(dir, target)
          const a = [PAGE_CHECK, target]
          if (args.until) a.push("--until", String(args.until))
          else if (args.wait !== undefined) a.push("--wait", String(Math.max(0, Math.min(1800, Number(args.wait) || 0))))
          const limit = Math.min(1900, Math.max(90, Number(args.limit) || 0, args.until ? 0 : (Number(args.wait) || 0) + 60))
          a.push("--timeout", String(limit))
          if (/^\d{2,4}x\d{2,4}$/.test(args.size || "")) a.push("--size", args.size)
          for (const e of args.checks || []) a.push("--eval", String(e))
          if (args.screenshot) a.push("--shot", path.resolve(dir, realPath(String(args.screenshot))))
          log(`page_check ${win(target)}`)
          markTried(`page_check ${target}`)
          let r = await run("node", a, dir, (limit + 60) * 1000)
          if (!r.ok && !r.out && /ENOENT|not recognized|not found/i.test(r.err)) r = await run("C:/Program Files/nodejs/node.exe", a, dir, (limit + 60) * 1000)
          return r.out || ("The page check could not run: " + oneLine(r.err, 500))
        },
      }),
    }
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
