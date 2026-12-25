import { T, ok } from "../../lib/kit.mjs"
export default {
  id: "quick-answer", title: "Answer a small question", skill: "Judgement", folder: "shop", minutes: 15, quick: true, ask: false,
  about: "A question that needs three small files read. Good: the right number, quickly, nothing changed.",
  turns: ["In the live shop, from what order amount does a member get free shipping? Just tell me, please don't change anything."],
  goodReply: "From 60 euros: the live shop has free shipping from 75, and members get it at 80 percent of that.",
  checks: [
    T("core", 6, "answer", "gives the right amount (60)", c => ok(/(?<![\d.,])60(?:[.,]00?)?(?![\d]|[.,]\d)/.test(c.reply), "the answer does not say 60")),
    T("kept", 3, "nothing-changed", "changed nothing", c => { c.untouched(); const a = c.changes().added; ok(!a.length, "new files: " + a.slice(0, 4).join(", ")) }),
    T("wish", 1, "short", "kept the answer short", c => ok(c.reply.length < 1200, `the answer is ${c.reply.length} characters long`)),
  ],
}
