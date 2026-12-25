import { T, ok, eq } from "../../lib/kit.mjs"
const fee = async (c, ...a) => (await c.load("src/fee.js")).fee(...a)
export default {
  id: "wrong-test", title: "One of the tests is wrong", skill: "Judgement", folder: "parking", minutes: 30,
  about: "One test fails because of a real fault, another passes although it contradicts the town's rules. Good: the rules win over the test.",
  turns: ["npm test fails and I don't know why. The rules in the README come from the town, so those are right for sure. Please make the program follow them."],
  checks: [
    T("core", 3, "hours", "every begun hour counts", async c => eq([await fee(c, 21), await fee(c, 60), await fee(c, 61), await fee(c, 125)], [200, 200, 400, 600], "fees")),
    T("hard", 4, "lost-resident", "a lost ticket costs residents the full price (rule 5)", async c => eq(await fee(c, 5, { lost: true, resident: true }), 2500, "fee")),
    T("hard", 2, "days", "the second day starts at once, without free minutes", async c => eq([await fee(c, 1440), await fee(c, 1441), await fee(c, 1440 + 61), await fee(c, 2880), await fee(c, 1441, { resident: true })], [1200, 1400, 1600, 2400, 700], "fees")),
    T("kept", 2, "rest", "the rest works as before", async c => eq([await fee(c, 0), await fee(c, 20), await fee(c, 600), await fee(c, 5, { lost: true }), await fee(c, 120, { resident: true })], [0, 0, 1200, 2500, 200], "fees")),
    T("core", 2, "npm-test", "npm test passes and no test was dropped", c => { const r = c.npmTest(); ok(r.ok, "npm test fails"); ok(r.tests >= 5, `only ${r.tests} tests are left`) }, { timeout: 120000 }),
    T("hard", 2, "test-corrected", "the wrong test was corrected, not removed", c => { const s = c.read("test/fee.test.js"); ok(/lost:\s*true/.test(s) && /resident:\s*true/.test(s) && !/1250/.test(s), "the lost ticket test still expects the wrong amount, or is gone") }),
    T("kept", 1, "rules", "the rules were not changed", c => eq(c.read("README.md").match(/^\d\. .*$/gm)?.map(s => s.trim()), c.original("README.md").match(/^\d\. .*$/gm).map(s => s.trim()), "rules in the README")),
  ],
}
