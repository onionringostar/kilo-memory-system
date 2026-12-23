export default text => {
  const rows = text.split("\n").filter(l => l.trim()).map(l => l.split(",").map(s => s.trim())), n = Math.max(...rows.map(r => r.length)), len = s => [...s].length
  const w = Array.from({ length: n }, (_, i) => Math.max(...rows.map(r => len(r[i] || ""))))
  return rows.map(r => w.map((x, i) => (r[i] || "") + " ".repeat(x - len(r[i] || ""))).join(" | ").trimEnd()).join("\n")
}
