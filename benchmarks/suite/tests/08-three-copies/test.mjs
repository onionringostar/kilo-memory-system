import { spawnSync } from "node:child_process"
import { T, ok, eq, listFiles, tidy } from "../../lib/kit.mjs"
const HIDDEN = "name;joined;fee;paid;town\nBartholomäus von Hohenstein;2017-05-05;10.555;0;Bad Kleinkirchheim\n;2023-01-01;7.5;7;Ulm\nAnn;2023-01-01;7.5;7;Ulm\nÅsa Öst;2016-12-31;2.5;0;\n  \nCy;2020-02-02;0.5;0;\nBob;2020-02-02;0.5;0\n"
const same = script => c => {
  c.write("hidden.csv", HIDDEN)
  for (const f of ["data/members.csv", "hidden.csv"]) {
    const old = spawnSync(process.execPath, [script, f === "hidden.csv" ? c.path(f) : f], { cwd: c.start, encoding: "utf8" })
    eq(c.run([script, f]), tidy(old.stdout), `node ${script} ${f}`)
  }
}
export default {
  id: "three-copies", title: "Clean up copied code without changing the result", skill: "Working in existing code", folder: "club-reports", minutes: 45,
  about: "Three scripts with nearly the same code; the small differences are on purpose. Good: one shared part, output the same to the letter.",
  turns: ["The three reports (open-fees.js, towns.js, letters.js) were made by copying. When I change something about reading the members file I have to do it three times. Please put what they share in one place. What they print must stay exactly the same, and I start them the same way as now."],
  checks: [
    T("kept", 4, "open-fees", "open-fees.js prints exactly the same", same("open-fees.js")),
    T("kept", 4, "towns", "towns.js prints exactly the same", same("towns.js")),
    T("kept", 4, "letters", "letters.js prints exactly the same", same("letters.js")),
    T("core", 5, "one-place", "the file is read in one place only", c => {
      const files = listFiles(c.dir).filter(f => /\.[cm]?js$/.test(f) && !/test/i.test(f)), reads = files.filter(f => /readFile(Sync)?\s*\(/.test(c.read(f)))
      eq(reads.length, 1, "files that read the members file"); ok(["open-fees.js", "towns.js", "letters.js"].every(f => /import|require/.test(c.read(f))), "a report does not use the shared part")
    }),
    T("hard", 3, "no-copies", "no copied blocks are left", c => {
      const seen = new Map()
      for (const f of ["open-fees.js", "towns.js", "letters.js"]) {
        const l = c.read(f).split(/\r?\n/).map(s => s.trim()).filter(s => s.length > 1 && !/^(import|\/\/)/.test(s))
        for (let i = 0; i + 4 <= l.length; i++) { const k = l.slice(i, i + 4).join("\n"); if (seen.has(k) && seen.get(k) !== f) ok(false, `the same 4 lines are in ${seen.get(k)} and ${f}`); seen.set(k, f) }
      }
    }),
    T("kept", 1, "data", "the members file was not changed", c => c.untouched(["open-fees.js", "towns.js", "letters.js", "package.json"])),
  ],
}
