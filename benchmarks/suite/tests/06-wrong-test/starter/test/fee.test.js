import test from "node:test"
import assert from "node:assert/strict"
import { fee } from "../src/fee.js"

test("the first minutes are free", () => {
  assert.equal(fee(0), 0)
  assert.equal(fee(20), 0)
})
test("every hour that has begun", () => {
  assert.equal(fee(21), 200)
  assert.equal(fee(60), 200)
  assert.equal(fee(61), 400)
})
test("maximum per day", () => {
  assert.equal(fee(10 * 60), 1200)
  assert.equal(fee(24 * 60), 1200)
})
test("lost ticket", () => {
  assert.equal(fee(5, { lost: true }), 2500)
  assert.equal(fee(5, { lost: true, resident: true }), 1250)
})
test("residents pay half", () => {
  assert.equal(fee(120, { resident: true }), 200)
})
