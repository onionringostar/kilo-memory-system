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
ALREADY DECIDED: decisions and constraints that apply, and anything that failed before (one line each).
DONE MEANS: the concrete result, e.g. "the page loads with no errors and window.cars.length > 0".
CHECK WITH: the exact cheap commands that prove it (syntax check, a tiny test script, at most ONE page_check run).
REPORT: under 250 words - what you did, the files, the check commands with their exact result, anything unfinished.
```

Tips:
- One task per brief. If a task is big (a new feature, a whole app), split it into parts first (tasks tool, action "add") - one builder per part, each part in its own file.
- A bug: the SAME builder finds the cause and fixes it. Write "Fix it as soon as you find the cause."
- Never ask for screenshots to judge looks: that is for the user at the end.
- For a retry, paste the checker's exact findings under "PROBLEMS TO FIX" and keep everything else the same.
- After a helper ran out of steps: send a fresh one with only the "what is left" part of its report.
- For the researcher, replace DONE MEANS with "QUESTION: the exact question to answer" and say "do not change files".
