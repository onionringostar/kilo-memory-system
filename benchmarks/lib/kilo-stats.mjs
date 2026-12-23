// Reads one benchmark run's chats from Kilo's own history (kilo.db), read only.
// Shared by bench.mjs (sheetcalc), blitzkrieg/blitz.mjs and suite/run.mjs (which has its own kilo.db per test).
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"

export const DEFAULT_DB = process.env.KILO_DB || path.join(os.homedir(), ".local", "share", "kilo", "kilo.db")
const norm = p => (/^[a-z]:[\\/]/i.test(p) ? p : path.resolve(p)).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()

export function kiloStats(dir, KILO_DB = DEFAULT_DB) {
  let db
  try {
    const { DatabaseSync } = sqliteModule()
    if (!fs.existsSync(KILO_DB)) return { error: "kilo.db not found at " + KILO_DB }
    try { db = new DatabaseSync(KILO_DB, { readOnly: true }) }
    catch { db = new DatabaseSync(pathToFileURL(KILO_DB).href + "?immutable=1", { readOnly: true }) }
  } catch (e) { return { error: e.message } }
  try {
    const want = norm(dir)
    const all = db.prepare("select id, parent_id, agent, model, title, directory, time_created, time_updated, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read from session where directory like ?")
      .all("%" + dir.split(/[\\/]/).filter(Boolean).pop() + "%").filter(s => norm(s.directory) === want)
    const ids = new Set(all.map(s => s.id))
    // helpers may carry another directory: follow parent links too
    let grew = true
    while (grew) {
      grew = false
      const marks = [...ids].map(() => "?").join(",")
      for (const s of db.prepare(`select id, parent_id, agent, model, title, directory, time_created, time_updated, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read from session where parent_id in (${marks})`).all(...ids))
        if (!ids.has(s.id)) { ids.add(s.id); all.push(s); grew = true }
    }
    if (!all.length) {
      // The prompt names the run folder: find a chat that started with it, wherever Kilo was opened.
      const name = dir.split(/[\\/]/).filter(Boolean).pop()
      for (const s of db.prepare("select id, parent_id, agent, model, title, directory, time_created, time_updated, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read from session where parent_id is null and time_created > ?").all(Date.now() - 14 * 864e5)) {
        const firstText = db.prepare("select p.data from part p join message m on m.id = p.message_id where p.session_id = ? order by p.time_created limit 3").all(s.id).map(r => JSON.parse(r.data).text || "").join(" ")
        if (firstText.includes(name)) { all.push(s); ids.add(s.id) }
      }
      if (all.length) { grew = true; while (grew) { grew = false; for (const s of db.prepare(`select id, parent_id, agent, model, title, directory, time_created, time_updated, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read from session where parent_id in (${[...ids].map(() => "?").join(",")})`).all(...ids)) if (!ids.has(s.id)) { ids.add(s.id); all.push(s); grew = true } } }
    }
    if (!all.length) {
      const created = fs.statSync(dir).birthtimeMs || fs.statSync(dir).mtimeMs
      const other = db.prepare("select directory from session where parent_id is null and time_created > ? and lower(replace(directory, '\\', '/')) like ?").get(created, "%/benchmarks%")
      return { error: "no Kilo chat found for this folder", wrongFolder: other ? other.directory : "" }
    }
    all.sort((a, b) => a.time_created - b.time_created)
    const roots = all.filter(s => !s.parent_id || !ids.has(s.parent_id))
    const helpers = all.filter(s => !roots.includes(s))
    const helperCount = {}
    for (const h of helpers) helperCount[h.agent || "?"] = (helperCount[h.agent || "?"] || 0) + 1
    const marks = all.map(() => "?").join(",")
    const msgs = db.prepare(`select id, session_id, time_created, data from message where session_id in (${marks}) order by time_created`).all(...all.map(s => s.id))
    const parts = db.prepare(`select session_id, time_created, data from part where session_id in (${marks}) order by time_created`).all(...all.map(s => s.id))

    const rootIds = new Set(roots.map(r => r.id))
    let userMsgs = 0, first = null, last = 0
    for (const m of msgs) {
      const d = JSON.parse(m.data)
      // a real user message has typed text (Kilo's own "Continue if you have next steps" and compaction markers are synthetic)
      const typed = d.role === "user" && rootIds.has(m.session_id) &&
        db.prepare("select data from part where message_id = ?").all(m.id).some(r => { const x = JSON.parse(r.data); return x.type === "text" && !x.synthetic && (x.text || "").trim() })
      if (typed) { userMsgs++; if (first == null) first = m.time_created }
      if (d.role === "assistant" && d.time?.completed) last = Math.max(last, d.time.completed)
    }
    const tools = {}, edited = {}
    let steps = 0, toolErrors = 0, compactions = 0, shellWrites = 0, peeked = "", lastRootText = ""
    let editsAfterCheck = 0, outputChars = 0, peakContext = 0
    const fetched = new Set(), compactionsBySession = {}
    for (const m of msgs) {
      try { const d = JSON.parse(m.data); const t = d.tokens; if (d.role === "assistant" && t) peakContext = Math.max(peakContext, (t.input || 0) + (t.cache?.read || 0)) } catch {}
    }
    const firstCheck = helpers.find(h => /check/i.test(h.agent || ""))
    for (const p of parts) {
      const d = JSON.parse(p.data)
      if (d.type === "step-start") steps++
      if (d.type === "compaction") { compactions++; compactionsBySession[p.session_id] = (compactionsBySession[p.session_id] || 0) + 1 }
      if (d.type === "text" && rootIds.has(p.session_id) && !d.synthetic) lastRootText = d.text || lastRootText
      if (d.type !== "tool") continue
      tools[d.tool] = (tools[d.tool] || 0) + 1
      if (d.state?.status === "error") toolErrors++
      const input = JSON.stringify(d.state?.input || {})
      outputChars += String(d.state?.output || "").length
      for (const u of input.match(/https?:\/\/[^\s"'\\)]+/g) || []) fetched.add(u)
      if (/memory system[\\/]+benchmarks|benchmarks[\\/]+[a-z0-9_-]+[\\/]+grader/i.test(input.replace(/\\\\/g, "\\"))) peeked = peeked || `${d.tool} ${input.slice(0, 120)}`
      if (["edit", "write", "patch", "multiedit"].includes(d.tool)) {
        const f = d.state?.input?.filePath || d.state?.input?.path || "?"
        edited[f] = (edited[f] || 0) + 1
        if (firstCheck && p.time_created > firstCheck.time_created) editsAfterCheck++
      }
      if (d.tool === "bash") {
        const c = String(d.state?.input?.command || "")
        // writes into the project through the shell (probe files in a temp folder are fine)
        if (/(Set-Content|Out-File|Add-Content|WriteAllText|>\s*["']?[^\s|&>]+\.(m?js|json|md|csv)\b)/i.test(c) && !/\btemp\b|\btmp\b|\$env:TEMP/i.test(c)) shellWrites++
      }
    }
    const firstCheckTime = firstCheck ? firstCheck.time_created : Infinity
    const buildersAfterCheck = helpers.filter(h => /build/i.test(h.agent || "") && h.time_created > firstCheckTime).length
    const editedList = Object.entries(edited).sort((a, b) => b[1] - a[1])
    let model = ""
    try { model = JSON.parse(roots[0].model || "{}").id || "" } catch {}
    const sum = k => all.reduce((a, s) => a + (s[k] || 0), 0)
    return {
      model, sessions: all.length, wallMs: first != null && last ? last - first : null,
      steps, toolCalls: Object.values(tools).reduce((a, b) => a + b, 0), toolErrors, compactions,
      toolText: Object.entries(tools).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", "),
      helperText: Object.entries(helperCount).map(([k, v]) => `${v} ${k}`).join(", ") || "none",
      helpers: helperCount, extraUserMessages: Math.max(0, userMsgs - 1),
      edits: Object.values(edited).reduce((a, b) => a + b, 0), filesEdited: editedList.length,
      mostEdited: editedList.slice(0, 3).map(([f, n]) => `${path.basename(f)} x${n}`).join(", ") || "-",
      editsAfterCheck, buildersAfterCheck, shellWrites, peeked,
      outputChars, peakContext, fetched: [...fetched],
      compactionsMain: roots.reduce((a, r) => a + (compactionsBySession[r.id] || 0), 0),
      tokensIn: sum("tokens_input"), tokensOut: sum("tokens_output"),
      chatClaimsAllDone: /\b(all (5|five) (items|tasks)|all (items|tasks) (are )?(done|complete)|everything (is )?(done|complete|finished)|all done)\b/i.test(lastRootText),
      tokens: `in ${sum("tokens_input")}, out ${sum("tokens_output")}, thinking ${sum("tokens_reasoning")}, cache read ${sum("tokens_cache_read")}`,
    }
  } catch (e) {
    return { error: e.message }
  } finally {
    try { db.close() } catch {}
  }
}

function sqliteModule() {
  // node:sqlite is built into Node 22.5+; loaded lazily so the rest still works without it.
  return process.getBuiltinModule("node:sqlite")
}
