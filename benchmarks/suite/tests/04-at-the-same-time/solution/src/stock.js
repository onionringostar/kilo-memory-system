import fs from "node:fs/promises"

export class Stock {
  constructor(file) { this.file = file }

  async load() {
    try { return JSON.parse(await fs.readFile(this.file, "utf8")) }
    catch (e) { if (e.code === "ENOENT") return {}; throw e }
  }
  async save(data) { await fs.writeFile(this.file, JSON.stringify(data, null, 2)) }

  // only one program at a time may read-change-write: a lock file says who
  async locked(work) {
    const lock = this.file + ".lock"
    for (;;) {
      try { await (await fs.open(lock, "wx")).close(); break } catch (e) {
        if (!["EEXIST", "EPERM", "EBUSY"].includes(e.code)) throw e
        const age = await fs.stat(lock).then(s => Date.now() - s.mtimeMs, () => 0)
        if (age > 10000) await fs.rm(lock, { force: true }).catch(() => {})
        await new Promise(r => setTimeout(r, 2 + Math.random() * 8))
      }
    }
    try { return await work() } finally { await fs.rm(lock, { force: true, maxRetries: 5 }) }
  }

  async level(name) { return this.locked(async () => (await this.load())[name] ?? 0) }

  async add(name, count) {
    check(count)
    return this.locked(async () => {
      const data = await this.load()
      data[name] = (data[name] ?? 0) + count
      await this.save(data)
      return data[name]
    })
  }

  async reserve(name, count) {
    check(count)
    return this.locked(async () => {
      const data = await this.load()
      if ((data[name] ?? 0) < count) return false
      data[name] -= count
      await this.save(data)
      return true
    })
  }
}

function check(count) {
  if (!Number.isInteger(count) || count <= 0) throw new Error("count must be a positive whole number")
}
