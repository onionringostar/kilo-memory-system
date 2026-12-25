export default (text, n = 5) => {
  const count = new Map()
  for (const w of text.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []) count.set(w, (count.get(w) || 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, Number(n)).map(([w, c]) => c + " " + w).join("\n")
}
