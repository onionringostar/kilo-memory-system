---
name: write-brief
description: Template for briefing a helper (builder, researcher or checker). Use before sending any helper a task with the task tool.
---
# Writing a helper brief

Helpers cannot see the chat and cannot ask questions. A vague brief guarantees guessing. Every brief has these parts, in plain words:

```
TASK T<number>: <the task in the user's own words>
GOAL: what must be true when you are finished.
PROJECT FOLDER: <full path>
FILES IN SCOPE: the files/folders to read or change (or "find them - start with ...").
WHERE: function names and line numbers from the researcher's report, so the helper reads only those parts.
EDGE CASES: example inputs that must work afterwards (from the researcher's report and the user's words).
DO NOT TOUCH: files or areas that are out of bounds.
ALREADY DECIDED: decisions and constraints that apply (from memory / earlier reports).
LESSONS: anything that failed before (from memory) - don't repeat it.
DONE MEANS: the concrete check, e.g. "running python app.py shows the new menu item and no errors".
CHECK WITH: the exact command(s) or small test the checker should run for this task.
REPORT: under 300 words - what you did, the files, how you checked it with the exact result, anything unfinished.
```

Tips:
- One task per brief. If a task is big, split it into tasks first (tasks tool, action "add").
- For a retry, paste the checker's exact findings under "PROBLEMS TO FIX" and keep everything else the same.
- For the researcher, replace DONE MEANS with "QUESTION: the exact question to answer" and say "do not change files".
