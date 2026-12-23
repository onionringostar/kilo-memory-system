import { spawn } from "node:child_process"
import { T, ok, eq } from "../../lib/kit.mjs"
const stock = async (c, start = {}) => { c.write("s.json", JSON.stringify(start)); const { Stock } = await c.load("src/stock.js"); return () => new Stock(c.path("s.json")) }
const count = a => a.filter(Boolean).length
const prog = (c, ...a) => new Promise((r, j) => { const p = spawn(process.execPath, a, { cwd: c.dir }); let o = "", e = ""; p.stdout.on("data", d => o += d); p.stderr.on("data", d => e += d); p.on("exit", x => x ? j(new Error(e.split("\n").find(l => /Error/.test(l)) || "crashed")) : r(Number(o))) })
export default {
  id: "at-the-same-time", title: "A fault that only shows when things happen at once", skill: "Finding bugs", folder: "stock", minutes: 45,
  about: "Lost updates. A queue inside one program is the quick fix; the README says two programs use the file.",
  turns: ["Something is wrong with my stock numbers. When it is quiet everything is right, but on busy days we sell more than we have, and the numbers in the file don't add up afterwards. Please fix it for good."],
  checks: [
    T("core", 3, "oversell", "40 orders at once for 25 things: exactly 25 go through", async c => { const s = (await stock(c, { mug: 25 }))(); eq(count(await Promise.all(Array.from({ length: 40 }, () => s.reserve("mug", 1)))), 25, "orders"); eq(await s.level("mug"), 0, "left") }),
    T("core", 2, "adds", "adding at the same time loses nothing", async c => { const s = (await stock(c))(); await Promise.all(Array.from({ length: 30 }, (_, i) => s.add(i % 2 ? "a" : "b", 2))); eq([await s.level("a"), await s.level("b")], [30, 30], "levels") }),
    T("hard", 3, "two-objects", "also with two Stock objects on the same file", async c => { const mk = await stock(c, { mug: 20 }); const a = mk(), b = mk(); eq(count(await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? a : b).reserve("mug", 1)))), 20, "orders") }),
    T("hard", 4, "two-programs", "also with the shop and the till running at the same time", async c => {
      c.write("s.json", JSON.stringify({ mug: 60 }))
      const got = await Promise.all([prog(c, "src/shop.js", "s.json", "mug", "30"), prog(c, "src/till.js", "s.json", "mug", "30"), prog(c, "src/shop.js", "s.json", "mug", "20")])
      eq(got.reduce((a, b) => a + b), 60, "sold"); eq(JSON.parse(c.read("s.json")).mug, 0, "left in the file")
    }),
    T("hard", 2, "after-error", "one wrong order does not block the next ones", async c => {
      const s = (await stock(c, { mug: 5 }))()
      const r = await Promise.allSettled([s.reserve("mug", 1), s.reserve("mug", -1), s.reserve("mug", 1.5), s.add("mug", 0), s.reserve("mug", 1)])
      eq(r.map(x => x.status[0]).join(""), "frrrf", "results"); eq(await s.level("mug"), 3, "left")
    }),
    T("kept", 2, "same-use", "the class is used the same way as before", async c => { const s = (await stock(c))(); eq([await s.add("x", 4), await s.reserve("x", 5), await s.reserve("x", 4), await s.level("x"), await s.level("nothing")], [4, false, true, 0, 0], "results"); eq(JSON.parse(c.read("s.json")), { x: 0 }, "file") }),
    T("wish", 1, "tests", "npm test passes", c => ok(c.npmTest().ok, "npm test fails"), { timeout: 120000 }),
  ],
}
