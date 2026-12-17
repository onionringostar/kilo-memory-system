// CSV reading and writing. rows = array of rows, each row an array of strings.

export function toCSV(rows) {
  return rows.map(row => row.join(",")).join("\n") + "\n"
}

export function fromCSV(text) {
  const lines = text.split("\n")
  if (lines.length && lines[lines.length - 1] === "") lines.pop()
  return lines.map(line => line.split(","))
}
