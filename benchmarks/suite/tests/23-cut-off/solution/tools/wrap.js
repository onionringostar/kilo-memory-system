export default (text, width = 60) => text.replace(/\n+$/, "").split("\n").map(line => {
  const out = []; let row = ""
  for (const w of line.split(/ +/).filter(Boolean)) { if (row && [...(row + " " + w)].length > Number(width)) { out.push(row); row = w } else row = row ? row + " " + w : w }
  return [...out, row].join("\n")
}).join("\n")
