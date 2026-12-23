const fs = require("fs"), zlib = require("zlib")
const [input = "orders.csv", output = "orders.xlsx"] = process.argv.slice(2)
function csv(text) {
  const rows = []; let row = [], cell = "", q = false
  text = text.replace(/^\ufeff/, "")
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c }
    else if (c === '"') q = true
    else if (c === ",") { row.push(cell); cell = "" }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = "" }
    else if (c !== "\r") cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter(r => r.some(x => x.trim()))
}
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const col = i => String.fromCharCode(65 + i)
const [head, ...rows] = csv(fs.readFileSync(input, "utf8"))
const di = head.indexOf("date"), ai = head.indexOf("amount"), pi = head.indexOf("pieces")
const months = {}
for (const r of rows) (months[r[di].slice(0, 7)] ??= []).push(r)
const names = Object.keys(months).sort()
const txt = (ref, v, s = 0) => `<c r="${ref}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${esc(v)}</t></is></c>`
const sheet = list => {
  const out = [`<row r="1">${head.map((h, i) => txt(col(i) + 1, h, 1)).join("")}</row>`]
  list.forEach((r, n) => out.push(`<row r="${n + 2}">${r.map((v, i) => i === ai || i === pi ? `<c r="${col(i)}${n + 2}"${i === ai ? ' s="2"' : ""}><v>${Number(v)}</v></c>` : txt(col(i) + (n + 2), v)).join("")}</row>`))
  const end = list.length + 2
  out.push(`<row r="${end}">${txt("A" + end, "Total", 1)}<c r="${col(ai)}${end}" s="3"><f>SUM(${col(ai)}2:${col(ai)}${end - 1})</f><v>${list.reduce((s, r) => s + Number(r[ai]), 0).toFixed(2)}</v></c></row>`)
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${out.join("")}</sheetData></worksheet>`
}
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = "application/vnd.openxmlformats-officedocument.spreadsheetml", R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
const files = {
  "[Content_Types].xml": `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${M}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${M}.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${M}.worksheet+xml"/>`).join("")}</Types>`,
  "_rels/.rels": `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  "xl/workbook.xml": `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId99" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
  "xl/styles.xml": `${X}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf fontId="0"/><xf fontId="1" applyFont="1"/><xf numFmtId="2" fontId="0" applyNumberFormat="1"/><xf numFmtId="2" fontId="1" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`,
}
names.forEach((n, i) => files[`xl/worksheets/sheet${i + 1}.xml`] = sheet(months[n]))
const local = [], central = []; let at = 0
for (const [name, text] of Object.entries(files)) {
  const n = Buffer.from(name), raw = Buffer.from(text), data = zlib.deflateRawSync(raw), h = Buffer.alloc(30), c = Buffer.alloc(46), crc = zlib.crc32(raw)
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26)
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42)
  local.push(h, n, data); central.push(c, n); at += 30 + n.length + data.length
}
const cd = Buffer.concat(central), e = Buffer.alloc(22), k = Object.keys(files).length
e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(k, 8); e.writeUInt16LE(k, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16)
fs.writeFileSync(output, Buffer.concat([...local, cd, e]))
console.log(`${output}: ${names.length} sheets, ${rows.length} orders`)
