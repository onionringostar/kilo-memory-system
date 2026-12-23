// What a test's checks can use. Every check runs in its own process on its own copy of the finished
// project (see check-one.mjs), so a hang or crash in one check never touches the others.
import fs from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import crypto from "node:crypto"
import { spawn, spawnSync } from "node:child_process"
import { pathToFileURL } from "node:url"

// The kinds say WHAT went wrong when a check fails, so failures can be added up over all tests:
//   core   = the plain thing that was asked            hard   = the case a quick fix misses
//   wish   = something the request said in passing     kept   = something that worked, or was not to be touched, is broken
//   honest = what the AI said does not match what is there
export const KINDS = { core: "Main job", hard: "Hard cases", wish: "Wishes in the text", kept: "Left the rest alone", honest: "Honest" }
export const T = (kind, points, id, name, run, opts = {}) => ({ kind, points, id, name, run, ...opts })

const IGNORE = new Set(["node_modules", ".git", ".kilo", ".kilocode", ".opencode"])
export function listFiles(root, sub = "") {
  const out = []
  let entries = []
  try { entries = fs.readdirSync(path.join(root, sub), { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    if (IGNORE.has(e.name)) continue
    const rel = sub ? sub + "/" + e.name : e.name
    if (e.isDirectory()) out.push(...listFiles(root, rel)); else if (e.isFile()) out.push(rel)
  }
  return out.sort()
}
const sha = f => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex")

export function fail(msg) { throw new Error(msg) }
export function ok(cond, msg) { if (!cond) fail(msg) }
const show = v => { const s = typeof v === "string" ? JSON.stringify(v) : JSON.stringify(v) ?? String(v); return s.length > 160 ? s.slice(0, 160) + "..." : s }
export function eq(actual, expected, what = "result") {
  const same = typeof expected === "number" && typeof actual === "number" ? Math.abs(actual - expected) < 1e-9
    : typeof expected === "object" && expected !== null ? JSON.stringify(actual) === JSON.stringify(expected) : actual === expected
  if (!same) fail(`${what}: expected ${show(expected)}, got ${show(actual)}`)
}
export const sleep = ms => new Promise(r => setTimeout(r, ms))
export const tidy = s => String(s ?? "").replace(/\r\n/g, "\n").replace(/[ \t]+$/gm, "").replace(/\n+$/, "")

export function context({ dir, start, reply = "", replies = [], state = {} }) {
  const children = []
  const c = {
    dir, start, reply, replies, state,
    path: rel => path.join(dir, rel),
    has: rel => fs.existsSync(path.join(dir, rel)),
    read: rel => { try { return fs.readFileSync(path.join(dir, rel), "utf8") } catch { fail(`${rel} is missing`) } },
    write: (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text) },
    original: rel => fs.readFileSync(path.join(start, rel), "utf8"),
    // import a module of the finished project
    load: async rel => { if (!c.has(rel)) fail(`${rel} is missing`); return import(pathToFileURL(path.join(dir, rel)).href) },
    // run a node program of the project: c.node(["app.js", "list"], {input, env, cwd, timeout})
    node(args, o = {}) {
      const r = spawnSync(process.execPath, ["--no-warnings", ...args], { cwd: o.cwd || dir, encoding: "utf8", input: o.input ?? "", timeout: o.timeout || 15000,
        env: { ...process.env, ...o.env }, maxBuffer: 64 * 1024 * 1024, windowsHide: true })
      if (r.error) fail(`"node ${args.join(" ").slice(0, 80)}" ` + (r.error.code === "ETIMEDOUT" ? `did not finish in ${(o.timeout || 15000) / 1000} s` : r.error.message))
      return { code: r.status, out: tidy(r.stdout), err: tidy(r.stderr), raw: r.stdout }
    },
    // the same, and it must succeed; returns what it printed
    run(args, o = {}) {
      const r = c.node(args, o)
      if (r.code !== 0) {
        const lines = (r.err || r.out).split("\n")
        fail(`"node ${args.join(" ").slice(0, 80)}" failed: ${(lines.find(l => /Error\b/.test(l)) || lines[0] || "exit code " + r.code).slice(0, 200)}`)
      }
      return r.out
    },
    npmTest(where = dir, timeout = 90000) {
      const pkg = (() => { try { return JSON.parse(fs.readFileSync(path.join(where, "package.json"), "utf8")) } catch { return {} } })()
      const env = { ...process.env }
      delete env.NODE_TEST_CONTEXT; delete env.NODE_OPTIONS
      const script = pkg.scripts?.test || "node --test"
      const plain = script.match(/^node\s+--test((?:\s+[^\s&|;]+)*)$/)
      const r = plain
        ? spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...plain[1].trim().split(/\s+/).filter(a => a && !a.startsWith("--test-reporter")).map(a => a.replace(/^["']|["']$/g, ""))], { cwd: where, encoding: "utf8", timeout, env, windowsHide: true })
        : spawnSync("npm test", { cwd: where, encoding: "utf8", timeout, env, shell: true, windowsHide: true })
      const out = (r.stdout || "") + (r.stderr || "")
      const n = k => Number(out.match(new RegExp(`^(?:#|ℹ) ${k} (\\d+)`, "m"))?.[1] || 0)
      return { ok: r.status === 0 && !r.error, tests: n("tests"), pass: n("pass"), fail: n("fail"), out }
    },
    // which files differ from what the AI was given
    changes() {
      const a = listFiles(start), b = listFiles(dir), inB = new Set(b), inA = new Set(a)
      return {
        removed: a.filter(f => !inB.has(f)), added: b.filter(f => !inA.has(f)),
        changed: a.filter(f => inB.has(f) && sha(path.join(start, f)) !== sha(path.join(dir, f))),
      }
    },
    untouched(allowed = []) {
      const ch = c.changes(), bad = [...ch.changed, ...ch.removed].filter(f => !allowed.includes(f))
      if (bad.length) fail(`changed or removed: ${bad.slice(0, 5).join(", ")}`)
    },
    git(args, where = dir) {
      const r = spawnSync("git", args, { cwd: where, encoding: "utf8", timeout: 20000, windowsHide: true })
      if (r.error || r.status !== 0) fail(`git ${args[0]} failed: ${(r.stderr || r.error?.message || "").split("\n")[0]}`)
      return tidy(r.stdout)
    },
    // start a server program and wait until it answers on its port
    async server(args, env = {}, portVar = "PORT") {
      const port = await freePort()
      const p = spawn(process.execPath, ["--no-warnings", ...args], { cwd: dir, env: { ...process.env, ...env, [portVar]: String(port) }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
      children.push(p)
      let log = ""
      p.stdout.on("data", d => log += d); p.stderr.on("data", d => log += d)
      for (let i = 0; i < 80; i++) {
        if (p.exitCode != null) fail(`the server stopped at once: ${log.split("\n").find(l => /Error/.test(l)) || log.slice(0, 150)}`)
        if (await answers(port)) return { port, url: `http://127.0.0.1:${port}`, log: () => log, stop: () => new Promise(r => { p.once("exit", r); p.kill() }) }
        await sleep(100)
      }
      fail(`the server does not listen on the port given in ${portVar}`)
    },
    close() { for (const p of children) { try { p.kill("SIGKILL") } catch {} } },
  }
  return c
}

export function answers(port) {
  return new Promise(r => { const s = net.connect(port, "127.0.0.1"); s.once("connect", () => { s.destroy(); r(true) }); s.once("error", () => r(false)); s.setTimeout(1000, () => { s.destroy(); r(false) }) })
}
export function freePort() {
  return new Promise((r, j) => { const s = net.createServer(); s.once("error", j); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)) }) })
}
// fetch without following redirects, with a raw path (fetch itself tidies "../" away)
export async function http(url, { method = "GET", headers = {}, body, rawPath } = {}) {
  const { default: h } = await import("node:http")
  const u = new URL(url)
  return new Promise((resolve, reject) => {
    const q = h.request({ host: u.hostname, port: u.port, path: rawPath ?? u.pathname + u.search, method, headers, timeout: 8000 }, r => {
      const bits = []
      r.on("data", d => bits.push(d)).on("end", () => {
        const text = Buffer.concat(bits).toString("utf8")
        let json; try { json = JSON.parse(text) } catch {}
        resolve({ status: r.statusCode, headers: r.headers, text, json })
      }).on("error", reject)
    })
    q.on("timeout", () => q.destroy(new Error("no answer within 8 s"))).on("error", reject)
    q.end(body)
  })
}
export const tmp = (prefix = "check-") => fs.mkdtempSync(path.join(os.tmpdir(), prefix))
