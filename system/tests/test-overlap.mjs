// Self-test for the 3D overlap probe (for maintainers). Run:  node system/tests/test-overlap.mjs
// Uses tiny stand-ins for three.js objects (no installs). With Edge/Chrome present it also runs
// page_check --overlaps on a small page.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
const here = path.dirname(fileURLToPath(import.meta.url))
const TOOLS = path.resolve(here, "../tools")
const { findOverlaps, describeOverlaps } = await import(new URL("../tools/overlap-probe.mjs", import.meta.url).href)

let failed = 0
const ok = (cond, name) => { console.log((cond ? "  PASS  " : "  FAIL  ") + name); if (!cond) failed++ }

// A closed box (12 triangles) as a fake mesh, placed by a translation matrix.
function box(name, cx, cy, cz, sx, sy, sz) {
  const x = [-sx / 2, sx / 2], y = [-sy / 2, sy / 2], z = [-sz / 2, sz / 2]
  const v = []; for (const a of x) for (const b of y) for (const c of z) v.push(a, b, c)
  const f = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
  const idx = []; for (const [a, b, c, d] of f) idx.push(a, b, c, a, c, d)
  return { isMesh: true, name, visible: true, children: [], geometry: { attributes: { position: { array: new Float32Array(v), itemSize: 3, count: 8 } }, index: { array: idx } },
    matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, cx, cy, cz, 1] } }
}
function scene(...kids) {
  const s = { isScene: true, name: "", visible: true, children: kids, traverse(fn) { fn(s); for (const k of kids) fn(k) } }
  for (const k of kids) k.parent = s
  return s
}
const pairs = (r) => r.pairs.map((p) => [p.a, p.b].sort().join("+"))

let r = findOverlaps(scene(box("floor", 0, -0.5, 0, 10, 1, 10), box("crate", 0, 0.5, 0, 1, 1, 1)))
ok(r.pairs.length === 0, "a crate resting on the floor is touching, not overlapping")
r = findOverlaps(scene(box("a", 0, 0, 0, 2, 2, 2), box("b", 1.5, 0, 0, 2, 2, 2)))
ok(pairs(r).includes("a+b"), "two boxes that cut into each other are reported")
r = findOverlaps(scene(box("disc", 0, 0, 0, 6, 0.4, 6), box("ring", 0, 0, 0, 0.4, 6, 6)))
ok(pairs(r).includes("disc+ring"), "a flat disc and an upright disc crossing through it are reported (the fake bevel gear)")
r = findOverlaps(scene(box("left", -1.01, 0, 0, 2, 2, 2), box("right", 1.01, 0, 0, 2, 2, 2)))
ok(r.pairs.length === 0, "two boxes with a small gap are not reported")
const car = box("", 0, 0.3, 0, 2, 0.6, 1), wheel = box("", 0.8, 0.1, 0.5, 0.4, 0.4, 0.3)
const carGroup = { name: "car_1", visible: true, children: [car, wheel] }; car.parent = wheel.parent = carGroup
const sc = { isScene: true, visible: true, children: [carGroup], traverse(fn) { fn(sc); fn(carGroup); fn(car); fn(wheel) } }; carGroup.parent = sc
r = findOverlaps(sc)
ok(r.pairs.length === 0, "unnamed parts of one object (car body and wheel) are not compared")
ok(/1 pair/.test(describeOverlaps(findOverlaps(scene(box("a", 0, 0, 0, 2, 2, 2), box("b", 1, 0, 0, 2, 2, 2))))), "the text report counts the pairs")
ok(/expose/.test(findOverlaps(null).error), "no scene -> says how to expose it")

const browser = process.env.PAGE_CHECK_BROWSER || ["/opt/pw-browsers/chromium", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find((b) => fs.existsSync(b))
if (browser) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "overlap-test-"))
  const src = fs.readFileSync(fileURLToPath(import.meta.url), "utf8")
  const boxFn = src.slice(src.indexOf("function box("), src.indexOf("function scene("))
  const sceneFn = src.slice(src.indexOf("function scene("), src.indexOf("const pairs"))
  fs.writeFileSync(path.join(dir, "page.html"), `<!doctype html><script>${boxFn}${sceneFn}
    window.__scene = scene(box("gear_a", 0, 0, 0, 6, 0.4, 6), box("gear_b", 0, 0, 0, 0.4, 6, 6), box("shop", 10, 0.5, 0, 1, 1, 1))</script>`)
  const run = (extra) => { try { return execFileSync(process.execPath, [path.join(TOOLS, "page-check.mjs"), path.join(dir, "page.html"), "--wait", "0", ...extra], { encoding: "utf8", env: { ...process.env, PAGE_CHECK_BROWSER: browser } }) } catch (e) { return String(e.stdout || e) } }
  const out = run(["--overlaps"])
  ok(/1 pair/.test(out) && /gear_a <-> gear_b/.test(out) && /browser: closed/.test(out), "page_check --overlaps finds the crossing gears in a page")
  const out2 = run(["--overlaps", "--ignore", "gear_b"])
  ok(/0 pair/.test(out2), "--ignore leaves named meshes out")
  fs.rmSync(dir, { recursive: true, force: true })
} else console.log("  SKIP  page_check --overlaps (no Edge/Chrome on this computer)")

console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll overlap checks passed")
process.exit(failed ? 1 : 0)
