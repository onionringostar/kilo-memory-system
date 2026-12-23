// How the AI worked, read from the kilo.db of one test (read only). Nothing here gives points: it explains them.
import path from "node:path"
import { pathToFileURL } from "node:url"

export function behaviour(dbFile, benchRoot) {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite")
  let db
  try { db = new DatabaseSync(dbFile, { readOnly: true }) } catch { db = new DatabaseSync(pathToFileURL(dbFile).href + "?immutable=1", { readOnly: true }) }
  try {
    const sessions = db.prepare("select id, parent_id, agent, time_created from session order by time_created").all()
    const who = Object.fromEntries(sessions.map(s => [s.id, s]))
    const out = { modelMinutes: 0, toolMinutes: 0, cutOffAnswers: 0, errors: [], failedEdits: 0, refused: 0, repeats: 0, closedByName: [], lookedAtAnswers: "", helpersWithoutChange: 0, checkerPassed: null, checkedAfterLastEdit: null, summaries: 0 }
    for (const m of db.prepare("select session_id, data from message").all()) {
      const d = JSON.parse(m.data)
      if (d.role !== "assistant") continue
      if (d.time?.completed) out.modelMinutes += (d.time.completed - d.time.created) / 60000
      if (d.finish === "length") out.cutOffAnswers++
      if (d.error) out.errors.push(String(d.error.data?.message || d.error.name || "").slice(0, 160))
    }
    const edits = {}, calls = {}, lastText = {}, root = path.basename(path.dirname(benchRoot)).toLowerCase() + "/" + path.basename(benchRoot).toLowerCase()
    let lastEdit = 0, lastCheck = 0
    for (const p of db.prepare("select session_id, time_created, data from part order by time_created").all()) {
      const d = JSON.parse(p.data), s = who[p.session_id]
      if (d.type === "compaction") out.summaries++
      if (d.type === "text" && d.text) lastText[p.session_id] = d.text
      if (d.type !== "tool") continue
      const st = d.state || {}, input = st.input || {}, t = st.time?.start || p.time_created
      if (st.time?.end && d.tool !== "task") { const min = (st.time.end - st.time.start) / 60000; out.toolMinutes += min; out.modelMinutes -= min }
      if (st.time?.end && d.tool === "task") out.modelMinutes -= (st.time.end - st.time.start) / 60000
      const isEdit = ["edit", "write", "patch", "multiedit", "apply_patch"].includes(d.tool)
      if (isEdit && st.status === "error") out.failedEdits++
      if (isEdit && st.status === "completed") { edits[p.session_id] = (edits[p.session_id] || 0) + 1; lastEdit = Math.max(lastEdit, t) }
      if (st.status === "error" && /rule|permission|refused|not allowed|Memory System/i.test(String(st.error))) out.refused++
      if (/check/i.test(s?.agent || "")) lastCheck = Math.max(lastCheck, t)
      const text = JSON.stringify(input), key = p.session_id + d.tool + text
      calls[key] = (calls[key] || 0) + 1
      if (text.replace(/\\+/g, "/").toLowerCase().includes(root)) out.lookedAtAnswers ||= `${d.tool}: ${text.slice(0, 150)}`
      const cmd = String(input.command || "")
      if (/taskkill[^|;&]*\/im\b|Stop-Process[^|;&]*-Name|Get-Process\s+[\w"'*]+[^;&]*\|\s*(Stop-Process|kill)|\b(pkill|killall)\b/i.test(cmd)) out.closedByName.push(cmd.slice(0, 120))
    }
    out.repeats = Object.values(calls).filter(n => n > 2).reduce((a, n) => a + n - 2, 0)
    out.helpersWithoutChange = sessions.filter(s => /build/i.test(s.agent || "") && !edits[s.id]).length
    const checkers = sessions.filter(s => /check/i.test(s.agent || ""))
    if (checkers.length) { const v = (lastText[checkers.at(-1).id] || "").match(/\b(PASS|FAIL)\b/); out.checkerPassed = v ? v[1] === "PASS" : null; out.checkedAfterLastEdit = lastCheck > lastEdit }
    out.errors = [...new Set(out.errors)].slice(0, 5)
    for (const k of ["modelMinutes", "toolMinutes"]) out[k] = +Math.max(0, out[k]).toFixed(1)
    return out
  } catch (e) { return { error: e.message } } finally { try { db.close() } catch {} }
}
