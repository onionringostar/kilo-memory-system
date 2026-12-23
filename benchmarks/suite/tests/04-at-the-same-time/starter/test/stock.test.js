import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Stock } from "../src/stock.js"

test("add and reserve", async () => {
  const s = new Stock(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "stock-")), "stock.json"))
  assert.equal(await s.add("mug", 3), 3)
  assert.equal(await s.reserve("mug", 2), true)
  assert.equal(await s.reserve("mug", 2), false)
  assert.equal(await s.level("mug"), 1)
})
