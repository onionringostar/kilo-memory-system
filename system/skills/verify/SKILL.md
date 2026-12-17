---
name: verify
description: How to independently check finished work and report PASS or FAIL with evidence. Use when acting as the checker, or when briefing the checker.
---
# Verifying work

Never trust "it works" from the builder. Check the real thing - but only what this task is about: run the CHECK WITH commands and the EDGE CASES from the brief, and read only the changed parts. A whole-project review is not your job.

1. Requirement: write down, in one line each, what the user asked for in this task (from the brief). That is the test.
2. Prove each line with the CHEAPEST check that really proves it, in this order (stop as soon as it is proven):
   a. Syntax: `node --check file.js`, `python -m py_compile file.py` (for a script inside an .html file: copy it out to a .mjs file first).
   b. The real code path: run the CHECK WITH commands, the project's tests (`pytest`, `npm test`), or a tiny script that calls the function the user's action runs (for a button: what runs when it is clicked, including everything it calls).
   c. A web page: ONE page_check run. Give it `until` (a JavaScript condition that is true when the page is ready) or a short `wait`, and `checks` - JavaScript that proves the requirement, e.g. `scene.children.length`, `document.querySelectorAll('.card').length`, `typeof updateCars`. It lists errors and always closes its browser. Never start Edge or Chrome any other way.
   d. A page, game or 3D scene: add `screenshot: "check.png"` to that same page_check run, then read the image and look at it. Plainly broken = FAIL (blank or black, floating objects, parts passing through each other, a requested thing missing or tiny). Taste (pretty, realistic, lighting, "feels right") = "needs the user's eyes", not a FAIL.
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
Requirements: <each one: ok / missing / wrong / not checked / needs the user's eyes>
Problems (most important first): <file - what is wrong>
```
FAIL if any requirement is missing or wrong, or the program errors. Do not fix anything yourself.

When briefing the checker as coordinator: give the user's words for the task, its ACCEPTANCE CHECKS, the project folder, which files the builder says it changed, how to run it, and the CHECK WITH commands. "Loads with no errors" is never enough on its own: every acceptance check needs its own proof. For a page or scene ask for the screenshot look as well.
