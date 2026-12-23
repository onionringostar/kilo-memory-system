import test from "node:test"
import assert from "node:assert/strict"
import { renewalDates, paidUntil } from "../src/renewals.js"

test("monthly dates", () => {
  assert.deepEqual(renewalDates({ joined: "2025-01-15", plan: "monthly" }, 3), ["2025-02-15", "2025-03-15", "2025-04-15"])
})
test("paid until", () => {
  assert.equal(paidUntil({ joined: "2025-01-15", plan: "quarterly" }, "2025-05-01"), "2025-07-15")
})
test("joined on the 31st", () => {
  assert.deepEqual(renewalDates({ joined: "2025-01-31", plan: "monthly" }, 3), ["2025-02-28", "2025-03-31", "2025-04-30"])
})
