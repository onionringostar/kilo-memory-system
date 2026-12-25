---
name: write-brief
description: Template for briefing a helper (builder, researcher or checker). Use before sending any helper a task with the task tool.
---
# Writing a helper brief

Helpers cannot see the chat and cannot ask questions. A vague brief guarantees guessing - but a huge brief wastes their limited room. Keep a brief UNDER 250 WORDS: no history, no pasted reports, no long lists of facts. Point to files instead (NOTES.md in the project folder, a saved report's path).

```
TASK T<number>: <the task in the user's own words>
GOAL: what must be true when you are finished.
PROJECT FOLDER: <full path>   (read NOTES.md there first, if it exists)
FILES IN SCOPE: the files to read or change (or "find them - start with ...").
WHERE: function names and line numbers, if known, so the helper reads only those parts.
EDGE CASES: example inputs that must work afterwards.
DO NOT TOUCH: files or areas that are out of bounds.
ALREADY DECIDED: decisions and constraints that apply, and anything that failed before (one line each). Copy the user's own limits word for word and add none of your own: "don't download art" does not mean "don't download anything". Helpers may use the web, downloads, package managers and any tool on the PC unless the user said otherwise.
DONE MEANS: the acceptance checks for this task - things the user would notice, each provable by a command or a page_check `checks` expression, e.g. "document.querySelectorAll('.card').length >= 8 and they are sorted by date", "after clicking Save and reloading, the edit is still there". Never only "loads with no errors". At least one check must measure the REAL result (what is shown or what the program outputs when it runs), not only the builder's own plan or data.
NOT ALLOWED: "by design" exceptions to the user's words; tests that skip the hard case.
CHECK WITH: the exact cheap commands that prove it (syntax check, a tiny test script, at most ONE page_check run).
REPORT: under 250 words - what you did, the files, the check commands with their exact result, anything unfinished.
```

Tips:
- Exact text the user requires (a file's content, a line format, a message): put it in its own fenced block and say "the file's text is exactly this". Helpers read files through a tool that adds `1: `, `2: ` line numbers, so text such as "1: DONE" written inline gets mistaken for numbered lines.
- One task per brief, or several small related tasks together (when each is small): then list each task's DONE MEANS separately. If a task is big (a new feature, a whole app), split it into parts first (tasks tool, action "add") - one builder per part, each part in its own file.
- A bug: the SAME builder finds the cause and fixes it. Write "Fix it as soon as you find the cause."
- Builders don't judge looks; the checker takes one screenshot and looks for plain breakage. Taste is the user's call.
- Keep the user's quality words ("photorealistic", "detailed", "smooth") in the brief, with what they mean in practice (textures, real lighting, more detail), so the builder doesn't build the simplest version.
- Connected things: name the one or two sources that are set directly; everything that depends on them is computed from them, and anything that should follow something else is linked to it.
- For a retry, paste the checker's exact findings under "PROBLEMS TO FIX" and keep everything else the same.
- After a helper ran out of steps: send a fresh one with only the "what is left" part of its report.
- For the checker: the user's words for this part, the project folder, which files changed, how to run it, and what has already been proven (so it can look elsewhere). Never say what may count as PASS or FAIL: the system adds the user's full request, which decides.
- For the researcher, replace DONE MEANS with "QUESTION: the exact question to answer" and say "do not change files".
