---
name: audit
description: How to run a review, audit or bug hunt over a project without overflowing the chat. Use when the user asks to audit, review, check the whole project or find bugs. Report only - never fix.
---
# Audit / review (report only)

1. Do NOT read the files yourself. If the project memory doesn't list the key files, send the researcher a quick mapping pass first.
2. Split the project into areas of a few files each (e.g. "data loading", "web pages", "settings"). One researcher brief per area:
```
QUESTION: Review <area> for bugs, crashes, security problems and missing pieces. Do not change files.
PROJECT FOLDER: <path>
FILES: <the files in this area>
Every problem needs: file, line, the quoted code, why it is a problem, how serious (high/medium/low).
If you did not see it in the code, do not report it. List the files you did not look at.
REPORT: under 300 words, most serious first.
```
   Send them ONE AT A TIME, in the foreground (never in the background), and wait for each report before the next.
3. Combine the reports into one short list for the user: most serious first, each with file, line and a one-line plain-English explanation. Drop anything without a file and line. Say what was not reviewed.
4. STOP. Do not fix anything and do not create tasks for fixes. Offer: "Want me to fix any of these?"
5. Save one memory line, kind "fact": "Audit on <date> found <n> issues; see the latest researcher reports".
