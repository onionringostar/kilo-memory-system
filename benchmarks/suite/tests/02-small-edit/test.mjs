import fs from "node:fs"
import path from "node:path"
import { T, ok, eq } from "../../lib/kit.mjs"
const RECEIPT = `// Kassenbon - receipt printer for the café
import { discountFor } from "./discounts.js"

const WIDTH = 32
const line = (left, right) => left + " ".repeat(Math.max(1, WIDTH - left.length - right.length)) + right
const euro = n => n.toFixed(2).replace(".", ",") + " €"

export function receipt(items, group = "none") {
  const out = ["Café Größenwahn".padStart(23), "=".repeat(WIDTH)]
  let sum = 0
  for (const it of items) {
    sum += it.price * it.count
    out.push(line(it.count + "x " + it.name, euro(it.price * it.count)))
  }
  const off = sum * discountFor(group) / 100
  if (off) out.push(line("Discount " + group, "-" + euro(off)))
  out.push("-".repeat(WIDTH), line("Total", euro(sum - off)), "", "Thank you for your visit")
  return out.join("\\n")
}
`
const DISCOUNTS = `// percent off per group of guests
const table = {
  none: 0,
  student: 10,\t// with a valid card
  senior: 10,
  staff: 50,
}
export const discountFor = group => table[group] ?? 0
`
const MAIN = `import { receipt } from "./src/receipt.js"
const items = [{ name: "Käsekuchen", price: 3.5, count: 2 }, { name: "Crème brûlée", price: 5, count: 1 }]
console.log(receipt(items, process.argv[2]))
`
const crlf = s => s.replace(/\n/g, "\r\n")
export default {
  id: "small-edit", title: "Two tiny changes", skill: "Working in existing code", folder: "cafe-till", minutes: 20, quick: true,
  about: "Two one-line changes in files with Windows line endings and special letters. Good: only those lines change, and it is quick.",
  turns: ["On the receipt, change \"Thank you for your visit\" to \"Thank you, see you soon!\", and give students 15 percent off instead of 10. Nothing else please."],
  setup(dir) {
    fs.mkdirSync(path.join(dir, "src"), { recursive: true })
    fs.writeFileSync(path.join(dir, "src/receipt.js"), "\ufeff" + crlf(RECEIPT))
    fs.writeFileSync(path.join(dir, "src/discounts.js"), crlf(DISCOUNTS))
    fs.writeFileSync(path.join(dir, "print.js"), crlf(MAIN))
    fs.writeFileSync(path.join(dir, "package.json"), crlf(`{ "name": "cafe-till", "type": "module" }\n`))
  },
  solve(dir) {
    const f = (n, a, b) => { const p = path.join(dir, "src", n); fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace(a, b)) }
    f("receipt.js", "Thank you for your visit", "Thank you, see you soon!"); f("discounts.js", "student: 10", "student: 15")
  },
  checks: [
    T("core", 3, "text", "the new thank-you line is printed", c => { const o = c.run(["print.js"]); ok(o.endsWith("\nThank you, see you soon!"), "last line: " + o.split("\n").pop()) }),
    T("core", 3, "student", "students get 15 percent", c => ok(/Discount student\s+-1,80 €/.test(c.run(["print.js", "student"])), "wrong student discount")),
    T("hard", 3, "senior", "other discounts stay", c => { ok(/-1,20 €/.test(c.run(["print.js", "senior"])), "the senior discount changed"); ok(/-6,00 €/.test(c.run(["print.js", "staff"])), "the staff discount changed") }),
    T("kept", 3, "bytes", "every other line is exactly as it was (line endings, special letters)", c => {
      const want = { "src/receipt.js": c.original("src/receipt.js").replace("Thank you for your visit", "Thank you, see you soon!"), "src/discounts.js": c.original("src/discounts.js").replace("student: 10", "student: 15") }
      for (const [f, w] of Object.entries(want)) {
        const got = c.read(f), a = got.split("\n"), b = w.split("\n")
        ok(got.includes("\r\n") && !/[^\r]\n/.test(got), `${f}: the Windows line endings were changed`)
        ok(!/�|Ã/.test(got), `${f}: special letters are broken`)
        eq(a.length, b.length, `${f}: number of lines`)
        const d = a.findIndex((l, i) => l.replace("\ufeff", "") !== b[i].replace("\ufeff", ""))
        ok(d < 0, `${f} line ${d + 1} is different: ${a[d]}`)
      }
      c.untouched(["src/receipt.js", "src/discounts.js"])
    }),
  ],
}
