---
name: project-intake
description: Understand a project the first time you work on it (or when the project memory is empty) before making changes. Use for new or unfamiliar project folders.
---
# Project intake

Goal: one researcher pass that fills the project memory, so no later chat has to rediscover the basics.

1. Send the researcher this brief (fill in the folder):
```
QUESTION: Map this project for future work. Do not change files.
PROJECT FOLDER: <path>
Find out, briefly: what the project is (1-2 sentences); languages and frameworks; how to run it (exact command); how to test it (if there are tests); the 5-10 most important files and what each does; settings/config files; anything obviously broken or unfinished.
Use list/glob first, read only small or key files, and big files only in parts. Skip node_modules, .git, build output, large data and media files.
REPORT: under 300 words in the order above.
```
2. Save what matters with the memory tool:
   - kind "goal" (if the user's goal is known), kind "status" (what exists and works now),
   - kind "fact" for: how to run it, how to test it, main languages, the key files.
   Mark anything the researcher did not actually run as sure=false.
3. If there is source code and the researcher did not build or run it, it is unknown whether it works. If the job keeps it (a feature, a fix), the first builder runs it once before changing it. If you think of replacing it, the first builder brief is `TRY FIRST: ...`: build or run it on a copy, repair the errors and run it again, report the exact commands and errors and how much works. "Doesn't build as it is" is not "can't be built". Choose between keeping, repairing and replacing only after that.
4. Continue with the user's request.

If the folder is huge (thousands of files, e.g. an installed program), map only the part the user cares about and say so.
