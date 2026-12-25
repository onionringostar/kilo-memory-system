import fs from "node:fs/promises"

export class Stock {
  constructor(file) { this.file = file }

  async load() {
    try { return JSON.parse(await fs.readFile(this.file, "utf8")) }
    catch (e) { if (e.code === "ENOENT") return {}; throw e }
  }
  async save(data) { await fs.writeFile(this.file, JSON.stringify(data, null, 2)) }

  async level(name) { return (await this.load())[name] ?? 0 }

  async add(name, count) {
    check(count)
    const data = await this.load()
    data[name] = (data[name] ?? 0) + count
    await this.save(data)
    return data[name]
  }

  async reserve(name, count) {
    check(count)
    const data = await this.load()
    if ((data[name] ?? 0) < count) return false
    data[name] -= count
    await this.save(data)
    return true
  }
}

function check(count) {
  if (!Number.isInteger(count) || count <= 0) throw new Error("count must be a positive whole number")
}
