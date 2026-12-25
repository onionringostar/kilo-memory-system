import test from "node:test"
import assert from "node:assert/strict"
import { toMinutes, merge, isOpen, nextOpening } from "../src/hours.js"

test("toMinutes", () => {
  assert.equal(toMinutes("09:30"), 570); assert.equal(toMinutes("00:00"), 0); assert.equal(toMinutes("24:00"), 1440)
  for (const t of ["24:01", "25:00", "9:30", "09:60", "", "09:30:00", "ab:cd"]) assert.throws(() => toMinutes(t), RangeError, t)
})
test("merge", () => {
  const input = [["14:00", "15:00"], ["09:00", "13:00"], ["10:00", "11:00"], ["13:00", "13:30"]]
  const copy = structuredClone(input)
  assert.deepEqual(merge(input), [["09:00", "13:30"], ["14:00", "15:00"]]); assert.deepEqual(input, copy); assert.deepEqual(merge([]), [])
})
test("isOpen", () => {
  const p = { 1: [["09:00", "12:00"], ["13:00", "18:00"]], 6: [["20:00", "02:00"]], 3: [["08:00", "08:00"]] }
  for (const [d, t, w] of [[1, "08:59", false], [1, "09:00", true], [1, "11:59", true], [1, "12:00", false], [1, "13:00", true], [2, "10:00", false], [6, "19:59", false], [6, "23:00", true], [0, "01:59", true], [0, "02:00", false], [6, "01:00", false], [3, "08:00", true], [4, "07:59", true], [4, "08:00", false]]) assert.equal(isOpen(p, d, t), w, d + " " + t)
})
test("nextOpening", () => {
  const p = { 1: [["13:00", "18:00"], ["09:00", "12:00"]] }
  assert.deepEqual(nextOpening(p, 1, "09:00"), { day: 1, time: "09:00" }); assert.deepEqual(nextOpening(p, 1, "09:01"), { day: 1, time: "13:00" })
  assert.deepEqual(nextOpening(p, 1, "13:01"), { day: 1, time: "09:00" }); assert.deepEqual(nextOpening(p, 6, "10:00"), { day: 1, time: "09:00" })
  assert.equal(nextOpening({}, 1, "09:00"), null); assert.equal(nextOpening({ 2: [] }, 1, "09:00"), null)
})
