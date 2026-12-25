import fs from "node:fs"
const FILE = new URL("../library.json", import.meta.url)

export function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"))
  } catch {
    return { books: [], members: [], loans: [] }
  }
}
export function save(data) {
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2))
}
