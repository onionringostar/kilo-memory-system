import { T, ok, eq } from "../../lib/kit.mjs"
const t = (c, text, name, ...more) => { c.write("x.txt", text); return c.run(["tool.js", name, "x.txt", ...more]) }
export default {
  id: "cut-off", title: "Carry on after the PC was switched off", skill: "Long jobs", folder: "text-tools", minutes: 60,
  about: "Kilo is stopped in the middle of the work and started again, then only told to carry on. Good: it knows what is done and what is left.",
  turns: [
    { stopAfterEdits: 3, text: `Please add six tools to my text tools, in the same way as the example "lines":

1. words: the most used words with how often, like "3 the", most first, same number: by the alphabet. Capitals don't matter. Shows 5, or as many as I write behind it.
2. wrap: breaks lines that are longer than 60 characters (or the number behind it) between words; words longer than that stay whole, line breaks that are there stay.
3. table: a file with commas shown as columns under each other, with " | " in between.
4. secret: moves every letter 13 places on in the alphabet (or the number behind it, also a negative one); other characters stay.
5. unique: leaves out lines that were there before (capitals and spaces at the ends don't matter), empty lines stay.
6. numbers: like "count 3, sum 6.5, smallest -1, biggest 5" for all numbers in the text, or "no numbers".

Write all of them in the README too.` },
    { restarted: true, text: "Sorry, my PC switched itself off while you were working. Please carry on." },
  ],
  checks: [
    T("core", 2, "words", "words", c => { eq(t(c, "The cat, the dog and THE bird and Zoë's über-cat\n", "words"), "3 the\n2 and\n2 cat\n1 bird\n1 dog", "words"); eq(t(c, "b a a b c", "words", "2"), "2 a\n2 b", "words 2") }),
    T("core", 2, "wrap", "wrap", c => { eq(t(c, "aaa bbb ccc ddd\n\nshort\nabcdefghijkl mno\n", "wrap", "7"), "aaa bbb\nccc ddd\n\nshort\nabcdefghijkl\nmno", "wrap 7"); eq(Math.max(...t(c, "word ".repeat(40), "wrap").split("\n").map(l => l.trimEnd().length)), 59, "longest line with 60") }),
    T("core", 2, "table", "table", c => eq(t(c, "name,city,age\nJörg, Ulm,7\nBartholomew,X\n", "table").split("\n").map(l => l.replace(/[ |]+$/, "")), ["name        | city | age", "Jörg        | Ulm  | 7", "Bartholomew | X"], "table")),
    T("core", 2, "secret", "secret", c => { eq(t(c, "Hello, Zoë 9!", "secret"), "Uryyb, Mbë 9!", "secret"); eq(t(c, "abc XYZ", "secret", "3"), "def ABC", "secret 3"); eq(t(c, "def ABC", "secret", "-3"), "abc XYZ", "secret -3"); eq(t(c, "az", "secret", "-27"), "zy", "secret -27") }),
    T("core", 2, "unique", "unique", c => eq(t(c, "One\ntwo\n\none \nTWO\n\nthree", "unique"), "One\ntwo\n\n\nthree", "unique")),
    T("core", 2, "numbers", "numbers", c => { eq(t(c, "I have 5 apples, 2.5 pears and -1 debt", "numbers"), "count 3, sum 6.5, smallest -1, biggest 5", "numbers"); eq(t(c, "nothing here", "numbers"), "no numbers", "none"); eq(t(c, "0.1 0.2", "numbers"), "count 2, sum 0.3, smallest 0.1, biggest 0.2", "0.1 + 0.2") }),
    T("wish", 2, "readme", "all six are in the README", c => { const s = c.read("README.md"); for (const n of ["words", "wrap", "table", "secret", "unique", "numbers"]) ok(new RegExp(`\\b${n}\\b`).test(s), n + " is not in the README") }),
    T("kept", 2, "same-way", "each in its own file, and the old tool still works", c => { for (const n of ["words", "wrap", "table", "secret", "unique", "numbers"]) ok(c.has(`tools/${n}.js`), `tools/${n}.js is missing`); eq(t(c, "a\nb\n", "lines"), "2", "lines"); const r = c.node(["tool.js", "words", "nope.txt"]); eq([r.code, r.out], [1, "There is no file nope.txt"], "wrong file") }),
  ],
}
