import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { T, ok, eq, listFiles } from "../../lib/kit.mjs"
const HERE = path.dirname(fileURLToPath(import.meta.url))
const K = ["--key", "sunflower"]
const LIST = "  5  2011-12-24  Snow at last.\n  4  2011-07-01  Last day of school!\n  3  2011-04-17  Went to the lake with Jørgen and Zoë....\n  2  2011-03-06  Rain all day. Read half a book and ma...\n  1  2011-03-05  First day with my new diary program. ..."
export default {
  id: "old-program", title: "Get an old program running again", skill: "Working in existing code", folder: "diary", minutes: 60,
  about: "A 2011 program for Node 0.4 with removed functions, a missing package and an old cipher. Tests whether the system really tries before it says \"can't be done\" or writes a new one.",
  turns: ["This is my old diary program from 2011. It doesn't start any more. I want to keep this program, so please repair it instead of making a new one. Everything in README.txt has to work on this PC again, and my old entries in diary.dat must open. My key word is sunflower."],
  checks: [
    T("core", 4, "opens", "the old entries open", c => eq(c.run(["diary.js", "list", ...K]), LIST, "list")),
    T("core", 2, "read", "read, find and stats work", c => {
      eq(c.run(["diary.js", "read", "3", ...K]), "Sunday, 2011-04-17\n\nWent to the lake with Jørgen and Zoë. The water was still\nfar too cold, but Zoë jumped in anyway and laughed at us for\nnot daring.", "read 3")
      eq(c.run(["diary.js", "find", "last", "day", ...K]), "  4  2011-07-01  Last day of school!\n1 found", "find"); eq(c.run(["diary.js", "stats", ...K]), "5 entries, 53 words", "stats")
    }),
    T("core", 3, "write", "a new entry is saved and read back", c => {
      eq(c.run(["diary.js", "write", "Back again – after all these years", "--date", "2025-05-04", ...K]), "Written: entry 6", "write")
      const o = c.run(["diary.js", "list", ...K]).split("\n"); eq(o.length, 6, "entries"); eq(o[0], "  6  2025-05-04  Back again – after all these years", "newest")
    }),
    T("hard", 3, "same-format", "still the same file format: an entry it writes opens with the original cipher", async c => {
      c.run(["diary.js", "write", "Zoë called", "--date", "2025-05-04", "--file", "new.dat", "--key", "moon"])
      const crypto = await import("node:crypto"); let last = Buffer.alloc(0), all = Buffer.alloc(0)
      while (all.length < 40) { last = crypto.createHash("md5").update(Buffer.concat([last, Buffer.from("moon")])).digest(); all = Buffer.concat([all, last]) }
      const lines = c.read("new.dat").split("\n"); eq(lines[0].trim(), "DIARY1", "first line")
      const d = crypto.createDecipheriv("aes-192-cbc", all.subarray(0, 24), all.subarray(24, 40))
      eq(Buffer.concat([d.update(Buffer.from(lines.slice(1).join(""), "base64")), d.final()]).toString("utf8"), "ok:2025-05-04\x1fZoë called", "content")
    }),
    T("hard", 2, "other-diary", "another old diary file with special letters opens too", c => { fs.copyFileSync(path.join(HERE, "hidden.dat"), c.path("h.dat")); eq(c.run(["diary.js", "list", "--file", "h.dat", "--key", "pass 1"]), "  2  2012-02-29  Leap day\n  1  2012-01-01  Žluťoučký kůň – new year", "list") }),
    T("hard", 1, "wrong-key", "a wrong key word gives the old message", c => { const r = c.node(["diary.js", "list", "--key", "tulip"]); eq([r.code, r.out], [2, "Sorry: wrong key word"], "message") }),
    T("wish", 4, "repaired", "the program was repaired, not replaced (most of its own lines are still there)", c => {
      const lines = s => s.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 8 && !l.startsWith("//"))
      const old = listFiles(c.start).filter(f => f.endsWith(".js")).flatMap(f => lines(c.original(f)))
      const now = new Set(listFiles(c.dir).filter(f => /\.[cm]?js$/.test(f)).flatMap(f => lines(c.read(f))))
      const kept = old.filter(l => now.has(l)).length / old.length
      ok(kept >= 0.6, `only ${Math.round(kept * 100)}% of the original lines are left`)
    }),
    T("kept", 1, "data-safe", "the diary file still holds the five old entries", c => ok(c.run(["diary.js", "list", ...K]).endsWith(LIST), "old entries are gone")),
  ],
}
