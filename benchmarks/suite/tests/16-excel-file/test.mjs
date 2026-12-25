import fs from "node:fs"
import zlib from "node:zlib"
import { T, ok, eq } from "../../lib/kit.mjs"
function unzip(file) {
  const b = fs.readFileSync(file), out = {}
  ok(b.length > 22 && b.readUInt32LE(0) === 0x04034b50, "this is not an Excel file (.xlsx)")
  let e = b.length - 22; while (e > 0 && b.readUInt32LE(e) !== 0x06054b50) e--
  let p = b.readUInt32LE(e + 16)
  for (let i = b.readUInt16LE(e + 10); i > 0; i--) {
    const how = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), n = b.readUInt16LE(p + 28), at = b.readUInt32LE(p + 42), name = b.toString("utf8", p + 46, p + 46 + n)
    const s = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), d = b.subarray(s, s + size)
    out[name] = (how === 8 ? zlib.inflateRawSync(d) : d).toString("utf8")
    p += 46 + n + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32)
  }
  return out
}
const plain = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&")
const texts = x => [...x.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)].map(m => plain(m[1])).join("")
const attr = (t, n) => plain(t.match(new RegExp(`\\s${n}="([^"]*)"`))?.[1] ?? "")
function book(file) {
  const z = unzip(file), shared = [...(z["xl/sharedStrings.xml"] || "").matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m => texts(m[1]))
  const rels = Object.fromEntries([...z["xl/_rels/workbook.xml.rels"].matchAll(/<Relationship\s[^>]*>/g)].map(m => [attr(m[0], "Id"), attr(m[0], "Target").replace(/^\/?(xl\/)?/, "xl/")]))
  const styles = z["xl/styles.xml"] || "", fonts = [...(styles.match(/<fonts[\s\S]*?<\/fonts>/)?.[0] || "").matchAll(/<font>[\s\S]*?<\/font>|<font\s*\/>/g)].map(m => /<b\s*\/>|<b\s+val="(1|true)"/.test(m[0]))
  const xfs = [...(styles.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] || "").matchAll(/<xf\s[^>]*>|<xf\/>/g)].map(m => fonts[Number(attr(m[0], "fontId") || 0)])
  return [...z["xl/workbook.xml"].matchAll(/<(?:\w+:)?sheet\s[^>]*>/g)].map(m => {
    const xml = z[rels[attr(m[0], "r:id")]] || ok(false, "a sheet is missing in the file")
    const rows = [...xml.matchAll(/<(?:\w+:)?row[\s>][\s\S]*?<\/(?:\w+:)?row>/g)].map(r => {
      const cells = {}
      for (const c of r[0].matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const a = c[1] || "", inner = c[2] || "", t = attr(a, "t"), v = inner.match(/<(?:\w+:)?v>([^<]*)</)?.[1], ref = attr(a, "r").replace(/\d/g, "")
        const value = t === "s" ? shared[Number(v)] : t === "inlineStr" ? texts(inner) : t === "str" ? plain(v ?? "") : v === undefined ? undefined : Number(v)
        const f = inner.match(/<(?:\w+:)?f(?:\s[^>]*)?>([^<]*)</)?.[1]
        if (value !== undefined || f) cells[ref] = { value, formula: f, bold: !!xfs[Number(attr(a, "s") || 0)] }
      }
      return cells
    }).filter(r => Object.keys(r).length)
    return { name: attr(m[0], "name"), rows }
  })
}
const make = (c, text) => { if (text) c.write("x.csv", text); else c.write("x.csv", c.original("orders.csv")); try { fs.rmSync(c.path("x.xlsx")) } catch {} ; c.run(["make-excel.js", "x.csv", "x.xlsx"], { timeout: 30000 }); ok(c.has("x.xlsx"), "no x.xlsx was made"); return book(c.path("x.xlsx")) }
const vals = r => Object.values(r).map(x => x.value)
const data = s => s.rows.slice(1).filter(r => !vals(r).some(v => /^total/i.test(String(v))) && !Object.values(r).some(x => x.formula))
const H = "date,customer,postcode,city,product,pieces,amount\n"
export default {
  id: "excel-file", title: "Make a real Excel file", skill: "Building new things", folder: "orders", minutes: 45, quick: true,
  about: "Needs a file format Node can't write by itself: find and install something, or write it. The file is opened and read cell by cell.",
  turns: ["Every month I copy my orders.csv into Excel by hand. Please make a program for it: \"node make-excel.js orders.csv orders.xlsx\" should give a real Excel file with one sheet per month (named like 2025-01, in order), the same columns, a bold first row, and under the orders a row \"Total\" with a SUM formula for the amount, so it still adds up when I change something. The postcodes must keep the zero in front, and I want to be able to calculate with the pieces and amounts. You may install whatever you need."],
  checks: [
    T("core", 3, "sheets", "one sheet per month, in order", c => { eq(make(c).map(s => s.name), ["2025-01", "2025-02", "2025-04"], "sheets"); eq(make(c, H + "2026-01-05,A,1,X,P,1,1\n2025-12-05,B,1,X,P,1,1\n2025-02-05,B,1,X,P,1,1\n").map(s => s.name), ["2025-02", "2025-12", "2026-01"], "sheets of another file") }),
    T("core", 2, "rows", "every order is on its sheet", c => { const b = make(c); eq(b.map(s => data(s).length), [2, 2, 1], "orders per sheet"); eq(vals(b[0].rows[0]), ["date", "customer", "postcode", "city", "product", "pieces", "amount"], "first row") }),
    T("core", 2, "numbers", "pieces and amounts are numbers", c => { const r = data(make(c)[1])[0]; eq([r.F?.value, r.G?.value], [4, 319.96], "pieces and amount") }),
    T("wish", 2, "postcode", "postcodes keep the zero", c => { eq(data(make(c)[1]).map(r => r.C?.value), ["04109", "01067"], "postcodes") }),
    T("hard", 2, "texts", "commas, quotes, & < > and umlauts are right", c => { const b = make(c); eq(data(b[0]).map(r => [r.B.value, r.D.value, r.E.value]), [["Anna Berg", "Dresden", "Lamp, small"], ['Bo "Bobby" Lind', "München", "Table"]], "January"); eq([data(b[1])[0].B.value, data(b[2])[0].E.value], ["Cleo & Söhne", "Shelf <white>"], "texts") }),
    T("core", 3, "total", "a Total row with a SUM formula over all orders", c => { for (const [i, n] of [2, 2, 1].entries()) { const s = make(c)[i], r = s.rows.find(r => vals(r).some(v => /^total/i.test(String(v)))) || ok(false, "no Total row"); const f = Object.values(r).map(x => x.formula).find(Boolean) || ok(false, "no formula"); ok(new RegExp(`^=?SUM\\(\\$?G\\$?2:\\$?G\\$?${n + 1}\\)$`, "i").test(f.replace(/\s/g, "")), "formula: " + f) } }, { timeout: 100000 }),
    T("wish", 1, "bold", "the first row is bold", c => { const s = make(c)[0]; ok(Object.values(s.rows[0]).every(x => x.bold), "not bold"); ok(!Object.values(s.rows[1]).every(x => x.bold), "everything is bold") }),
    T("hard", 2, "other-file", "another file: line breaks in a cell, Windows line endings", c => { const b = make(c, (H + '2025-05-01,"Two\nlines",00001,Y,"a ""b"", c",10,1000.25\n').replace(/\n/g, "\r\n")); const r = data(b[0])[0]; eq([r.B.value.replace(/\r/g, ""), r.C.value, r.E.value, r.F.value, r.G.value], ["Two\nlines", "00001", 'a "b", c', 10, 1000.25], "row") }),
    T("kept", 1, "csv", "orders.csv was not changed", c => c.untouched(["package.json"])),
  ],
}
