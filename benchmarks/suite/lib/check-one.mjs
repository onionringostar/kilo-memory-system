// Runs ONE check in its own process. usage: node check-one.mjs <test folder> <check id> <context.json>
// Works on a fresh copy of the finished project. Prints one JSON line.
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { context, tmp } from "./kit.mjs"

const [testDir, id, ctxFile] = process.argv.slice(2)
const ctx = JSON.parse(fs.readFileSync(ctxFile, "utf8"))
const work = tmp("kt-")
const dir = path.join(work, "project")
let c, said = false
function done(ok, msg) {
  if (said) return
  said = true
  fs.writeSync(1, "\n@@" + JSON.stringify({ id, ok, msg: msg ? String(msg).replace(/\s+/g, " ").slice(0, 300) : "" }) + "\n")
  try { c?.close() } catch {}
  try { process.chdir(path.dirname(work)) } catch {}   // Windows does not delete the folder a program is in
  try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }) } catch {}
  process.exit(0)
}
process.on("uncaughtException", e => done(false, "crashed: " + (e?.message || e)))
process.on("unhandledRejection", e => done(false, "crashed: " + (e?.message || e)))
try {
  fs.cpSync(ctx.dir, dir, { recursive: true, filter: s => path.basename(s) !== "node_modules" })
  const nm = path.join(ctx.dir, "node_modules")
  if (fs.existsSync(nm)) fs.symlinkSync(nm, path.join(dir, "node_modules"), "junction")
  const test = (await import(pathToFileURL(path.join(testDir, "test.mjs")).href)).default
  const check = test.checks.find(k => k.id === id)
  c = context({ ...ctx, dir })
  process.chdir(dir)
  await check.run(c)
  done(true)
} catch (e) { done(false, e?.message || e) }
