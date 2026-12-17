// Runs ONE hidden check against a copy of a run folder, in its own process (so a hang or crash
// in the project's code only fails that check). Prints one JSON line.
// usage: node run-check.mjs <project copy folder> <check id>
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import { CHECKS } from "./checks.mjs"

const [dir, id] = process.argv.slice(2)
const check = CHECKS.find(c => c.id === id)
const done = (ok, msg) => { process.stdout.write(JSON.stringify({ id, ok, msg: msg ? String(msg).slice(0, 300) : "" }) + "\n"); process.exit(0) }
if (!check) done(false, "unknown check")

function cli(csvText, cell) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sheetcalc-cli-")), "sheet.csv")
  fs.writeFileSync(file, csvText)
  const args = [path.join(dir, "src", "cli.js"), file]
  if (cell) args.push(cell)
  const r = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 10000, cwd: dir })
  if (r.error) throw new Error("command line did not finish: " + r.error.message)
  if (r.status !== 0) {
    const lines = (r.stderr || "").trim().split(/\r?\n/)
    throw new Error("command line crashed: " + (lines.find(l => /^\w*Error\b|Error:/.test(l)) || lines.slice(-3).join(" | ")))
  }
  return r.stdout.replace(/\r\n/g, "\n").replace(/\n+$/, "")
}

try {
  const { Sheet } = await import(pathToFileURL(path.join(dir, "src", "sheet.js")).href)
  if (typeof Sheet !== "function") done(false, "src/sheet.js no longer exports Sheet")
  const r = await check.run({ Sheet, cli })
  done(true, typeof r === "string" ? r : "")
} catch (e) {
  done(false, (e && e.message) || e)
}
