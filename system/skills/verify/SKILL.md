---
name: verify
description: How to independently check finished work and report PASS or FAIL with evidence. Use when acting as the checker, or when briefing the checker.
---
# Verifying work

Never trust "it works" from the builder. Check the real thing - but only what this task is about: run the CHECK WITH commands and the EDGE CASES from the brief, and read only the changed parts. A whole-project review is not your job.

1. Requirement: write down, in one line each, what the user asked for in this task (from the brief). That is the test.
2. Run it - the REAL path the user takes, end to end (for a button: the code that runs when it is clicked, including everything it calls), not just the changed helper:
   - Program: start it the way the user would (e.g. `python app.py`, open the page, run the script). If it needs input, give sensible input.
   - Tests: run the project's tests if there are any (`pytest`, `npm test`, ...).
   - Copy the exact output or error text into your notes.
3. Changes: if the folder is a git repository, run `git status` and `git diff`. Otherwise read the files named in the brief. Check:
   - only the expected files changed,
   - nothing unrelated was deleted or rewritten,
   - no leftover debug code, no passwords or keys added.
4. Compare each requirement line with what you saw. A requirement you could not check is "not checked", never PASS.
5. Report (under 300 words):
```
PASS | FAIL
Ran: <commands> -> <result, exact output where it matters>
Requirements: <each one: ok / missing / wrong / not checked>
Problems (most important first): <file - what is wrong>
```
FAIL if any requirement is missing or wrong, or the program errors. Do not fix anything yourself.

When briefing the checker as coordinator: give the user's words for the task, the project folder, which files the builder says it changed, and how to run the program if known.
