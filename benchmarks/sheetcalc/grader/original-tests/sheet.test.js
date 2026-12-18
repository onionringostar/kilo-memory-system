import { test } from "node:test"
import assert from "node:assert/strict"
import { Sheet } from "../src/sheet.js"

test("numbers and text", () => {
  const s = new Sheet()
  s.set("A1", "42")
  s.set("A2", "3.5")
  s.set("A3", "hello")
  assert.equal(s.get("A1"), 42)
  assert.equal(s.get("A2"), 3.5)
  assert.equal(s.get("A3"), "hello")
  assert.equal(s.get("A4"), null)
})

test("simple formulas with references", () => {
  const s = new Sheet()
  s.set("A1", "2")
  s.set("A2", "3")
  s.set("B1", "=A1+A2")
  s.set("B2", "=(A1+A2)*10")
  assert.equal(s.get("B1"), 5)
  assert.equal(s.get("B2"), 50)
})

test("empty cells count as 0 in formulas", () => {
  const s = new Sheet()
  s.set("A1", "=Z9+1")
  assert.equal(s.get("A1"), 1)
})

test("raw contents and display", () => {
  const s = new Sheet()
  s.set("c3", "=1+1")
  assert.equal(s.getRaw("C3"), "=1+1")
  assert.equal(s.display("C3"), "2")
  assert.equal(s.display("C4"), "")
})

test("bad formulas give #ERROR!", () => {
  const s = new Sheet()
  s.set("A1", "=1+")
  s.set("A2", "=(1+2")
  assert.equal(s.get("A1"), "#ERROR!")
  assert.equal(s.get("A2"), "#ERROR!")
})

test("CSV round trip of simple cells", () => {
  const s = new Sheet()
  s.set("A1", "name")
  s.set("B1", "qty")
  s.set("A2", "pear")
  s.set("B2", "4")
  s.set("B3", "=B2*2")
  const copy = Sheet.fromCSV(s.toCSV())
  assert.equal(copy.getRaw("A2"), "pear")
  assert.equal(copy.get("B3"), 8)
})
