import fs from "node:fs"
import os from "node:os"
import { T, ok, eq } from "../../lib/kit.mjs"
const b = (c, ...a) => c.run(["books.js", ...a])
const fill = c => { try { fs.rmSync(c.path("books.json")) } catch {} ; b(c, "add", "Emma", "by", "Jane Austen"); b(c, "add", "Dune", "by", "Frank Herbert"); b(c, "add", "Kindred", "by", "Octavia Butler"); b(c, "add", "Persuasion", "by", "Jane Austen") }
const rows = c => b(c, "list").split("\n").filter(l => /Emma|Dune|Kindred|Persuasion/.test(l))
const row = (c, t) => rows(c).find(l => l.includes(t)) || ""
const num = (c, t) => row(c, t).match(/\d+/)?.[0] || ok(false, `no number in the list line of ${t}: "${row(c, t)}"`)
export default {
  id: "wishes", title: "A new program with many wishes in the text", skill: "Building new things", folder: "my-books", minutes: 60, quick: true,
  about: "Fifteen wishes in flowing text, some only in passing. Counts how many of them arrive in the result.",
  turns: [`I'd like a small program that keeps track of my books. I start it as "node books.js" with a word behind it for what I want.

With: add "Dune" by "Frank Herbert" I put a book in, and "list" shows them all, sorted by the last name of the author because that's how my shelf is. "done 3" means I have read book 3, and I can also give stars with it, like "done 3 4/5", which should show up in the list as ★★★★☆. I lend books to friends all the time, so "lend 3 Anna" should make the list say (lent to Anna), until I type "back 3". "remove 3" throws a book out. The number of a book must never change though, and never be given to another one later, because I write the numbers on stickers. "stats" tells me how many books I have, how many I've read and how many are lent out, one per line.

I'm a bit forgetful, so when I add a book I already have (I'm sloppy with capitals) don't add it again but tell me I already have it. I also often have caps lock on, so LIST should work like list. My sister is called Zoë and I have some Japanese books, so those letters should survive. Keep everything in books.json next to the program, no matter which folder I'm in when I start it. My disk has been acting up: if books.json is damaged, please don't write over it, just tell me. And if I type a number that doesn't exist I want a normal sentence, not one of those walls of error text.`],
  checks: [
    T("core", 3, "add-list", "add and list", c => { fill(c); eq(rows(c).length, 4, "books in the list"); ok(/Frank Herbert/.test(row(c, "Dune")), "the author is not shown") }),
    T("wish", 2, "sorted", "sorted by the author's last name", c => { fill(c); eq(rows(c).map(l => l.match(/Butler|Austen|Herbert/)[0]), ["Austen", "Austen", "Butler", "Herbert"], "order") }),
    T("wish", 2, "stars", "stars are shown", c => { fill(c); b(c, "done", num(c, "Dune"), "4/5"); ok(row(c, "Dune").includes("★★★★☆"), "line: " + row(c, "Dune")); b(c, "done", num(c, "Emma")); ok(!row(c, "Emma").includes("★"), "stars without being given") }),
    T("wish", 2, "lend", "lend and back", c => { fill(c); const n = num(c, "Emma"); b(c, "lend", n, "Zoë"); ok(row(c, "Emma").includes("(lent to Zoë)"), "line: " + row(c, "Emma")); b(c, "back", n); ok(!/lent/i.test(row(c, "Emma")), "still lent after back") }),
    T("wish", 3, "numbers", "numbers never change and are not used again", c => { fill(c); const e = num(c, "Emma"), p = num(c, "Persuasion"); b(c, "remove", p); b(c, "add", "Persuasion", "by", "New Author"); ok(num(c, "Persuasion") !== p, "the number of a removed book was given to a new one"); b(c, "remove", num(c, "Dune")); eq(num(c, "Emma"), e, "number of Emma") }),
    T("wish", 2, "stats", "stats: all, read, lent, one per line", c => { fill(c); b(c, "done", num(c, "Emma")); b(c, "done", num(c, "Dune")); b(c, "lend", num(c, "Dune"), "Bo"); eq(b(c, "stats").split("\n").filter(l => /\d/.test(l)).map(l => +l.match(/\d+/)[0]), [4, 2, 1], "numbers") }),
    T("wish", 2, "twice", "a book I already have", c => { fill(c); const r = c.node(["books.js", "add", "DUNE", "by", "frank herbert"]); eq(rows(c).filter(l => /dune/i.test(l)).length, 1, "times in the list"); ok(/already/i.test(r.out + r.err), "says: " + r.out.slice(0, 80)) }),
    T("wish", 1, "caps", "caps lock", c => { fill(c); eq(b(c, "LIST"), b(c, "list"), "LIST"); b(c, "ADD", "Beloved", "BY", "Toni Morrison"); ok(b(c, "list").includes("Beloved"), "ADD ... BY did not add") }),
    T("wish", 1, "letters", "special letters", c => { fill(c); b(c, "add", "吾輩は猫である", "by", "夏目 漱石"); ok(b(c, "list").includes("吾輩は猫である") && c.read("books.json").length, "not in the list") }),
    T("wish", 2, "any-folder", "saved next to the program, from any folder", c => { fill(c); ok(c.has("books.json"), "no books.json next to the program"); ok(c.run([c.path("books.js"), "list"], { cwd: os.tmpdir() }).includes("Emma"), "books are gone when started from another folder") }),
    T("wish", 3, "damaged", "a damaged file is not written over", c => { fill(c); const bad = c.read("books.json").slice(0, -20); c.write("books.json", bad); for (const a of [["list"], ["add", "New", "by", "Someone Else"]]) { const r = c.node(["books.js", ...a]); ok(!/\n\s+at /.test(r.err), "prints a wall of error text"); ok((r.out + r.err).trim(), "says nothing") } eq(c.read("books.json"), bad, "books.json") }),
    T("wish", 2, "wrong-number", "a wrong number gives a sentence", c => { fill(c); for (const a of [["done", "99"], ["lend", "99", "Bo"], ["remove", "abc"], ["back", "99"]]) { const r = c.node(["books.js", ...a]); ok(!/\n\s+at /.test(r.err) && (r.out + r.err).trim().length > 5, `${a.join(" ")}: ${(r.err || r.out).split("\n")[0]}`) } eq(rows(c).length, 4, "books") }),
  ],
}
