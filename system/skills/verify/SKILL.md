---
name: verify
description: How to independently check finished work and report PASS or FAIL with evidence. Use when acting as the checker, or when briefing the checker.
---
# Verifying work

Never trust "it works" from the builder. Check the real thing - but only what this task is about: run the CHECK WITH commands and the EDGE CASES from the brief, and read only the changed parts. A whole-project review is not your job.

Try to break it. The builder's own tests only show what the builder thought of:
- Read them for loopholes: skipped cases (`continue`, "only the easy ones", "decorative"), huge tolerances, checks of the plan's numbers instead of the real result. Report any loophole that hides part of the user's request.
- Prove the riskiest claim one way the builder did not (another input, another moment in time, the real page or program instead of the builder's data). A one-off probe script piped into node (`@'...'@ | node --input-type=module -`) is fine; do not add files to the project.
- "By design", "intended", "documented in NOTES.md" are the builder's words, not the user's. They never excuse a problem the user's words rule out.
- Existing tests or check scripts are evidence, not the spec: "no test covers that" never turns a gap into a PASS.
- The read tool's `N: ` line numbers are not in the file. Check exact text with `Get-Content -Raw`.

- Use the result once like the user: a page or program: normal start, then their clicks and keys from the first screen on; a script: run it on real input; a library or service: call it from outside. The builder's own test modes skip those parts.

1. Requirement: write down, in one line each, what the user asked for in this task (from the brief). That is the test.
2. Prove each line with the CHEAPEST check that really proves it, in this order (stop as soon as it is proven):
   a. Syntax: `node --check file.js`, `python -m py_compile file.py` (for a script inside an .html file: copy it out to a .mjs file first).
   b. The real code path: run the CHECK WITH commands, the project's tests (`pytest`, `npm test`), or a tiny script that calls the function the user's action runs (for a button: what runs when it is clicked, including everything it calls).
   c. A web page: ONE page_check run. Give it `until` (a JavaScript condition that is true when the page is ready) or a short `wait`, and `checks` - JavaScript that proves the requirement, e.g. `document.querySelectorAll('.card').length`, `document.title`, `typeof saveOrder`; an async function that clicks and types is fine. Return only the values you need. Checks that take long need a higher `limit`; "it keeps running for 20 minutes" is `wait: 1200`. It lists errors and always closes its browser. Never start Edge or Chrome any other way.
   d. Anything with a look that opens in a browser: add `screenshot: "check.png"` to that same page_check run, then read the image and look at it. Plainly broken = FAIL (blank or black, text cut off, parts that overlap or hang loose, a requested thing missing, out of reach or tiny). Taste (pretty, realistic, lighting, "feels right") = "needs the user's eyes", not a FAIL.
   Copy the exact output or error text into your notes.
3. Changes: if the folder is a git repository, run `git status` and `git diff`. Otherwise read the files named in the brief. Check:
   - only the expected files changed,
   - nothing unrelated was deleted or rewritten,
   - no leftover debug code, no passwords or keys added.
4. Compare each requirement line with what you saw. A requirement you could not check is "not checked", never PASS.
5. Report (under 250 words):
```
PASS | FAIL
Ran: <commands> -> <result, exact output where it matters>
T<number>: OK | FAIL | NOT CHECKED - <proof>   (one line per task, when the brief lists several; write only the one word that fits)
LIKE THE USER: <what you did the way the user will> -> <what happened>   (or: not possible - <why>)
Requirements: <each one: ok / missing / wrong / not checked / needs the user's eyes>
Problems (most important first): <file - what is wrong>
```
FAIL if any requirement is missing or wrong, or the program errors. Do not fix anything yourself.

When briefing the checker as coordinator: never say what may count as PASS or FAIL (the system adds the user's full request, which decides). Give the user's words for the task, its ACCEPTANCE CHECKS, the project folder, which files the builder says it changed, how to run it, and the CHECK WITH commands. "Loads with no errors" is never enough on its own: every acceptance check needs its own proof. For a page or scene ask for the screenshot look as well.
