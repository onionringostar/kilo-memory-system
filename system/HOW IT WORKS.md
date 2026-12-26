# How the Memory System works (for maintainers / future AI sessions)

Design goal: the user talks to one chat only and never re-explains anything. Deterministic where possible:
the plugin records tasks, reports, journal and compaction summaries; the model only decides what to save
through two plugin tools.

## Pieces
| Piece | Where | Role |
|---|---|---|
| Kilo plugin | `%USERPROFILE%\.config\kilo\plugin\memory-system.js` (master: `system\kilo-config\plugin\`) | Memory block, `tasks` + `memory` tools, saves helper reports, journal, compaction summary, nudges, context shrinking, memory-only GitHub backup |
| Kilo config | `%USERPROFILE%\.config\kilo\kilo.jsonc` (master: `system\kilo-config\kilo.jsonc`) | Agents (coordinator, solo, researcher, builder, checker), permissions, step limits, compaction, skills path, trimmed tool list |
| Model config | `%USERPROFILE%\.config\kilo\kilo.json` | Written by `system\models.ps1` from `settings\models.json`: Unsloth provider, models, active `model`, `default_agent` |
| Agent prompts | `system\agents\*.md` | Referenced via `{file:}` in kilo.jsonc and models.ps1. `craft.md` = how to do good work, added behind coordinator, solo and builder |
| Skills | `system\skills\*\SKILL.md` | write-brief, project-intake, audit, add-model (loaded on demand) |
| Page checker | `system\tools\page-check.mjs` | Hidden-browser check of a web page, always closed afterwards (also the `page_check` tool) |
| Launcher | `system\start-ai.ps1` | `unsloth run --model <repo> --gguf-variant <v> --context-length <n> --port 8888 --disable-tools --api-only`, waits for `/v1/models`, reads `/v1/props` n_ctx, writes kilo.json, opens Kilo |
| Installer | `system\repair.ps1` | Dated backup of Kilo settings, copies config + plugin with the real folder path, writes kilo.json for the primary model |

## Plugin behaviour
- `chat.message`: records the request and agent; detects helper sessions (parentID); flags report-only
  requests (no nudging); recognises its own nudge by exact text (a user message is never swallowed).
- `experimental.chat.system.transform`: one memory block per session, cached for the prompt cache; rebuilt
  after compaction and after the `tasks`/`memory` tools change something. Helpers get project background only.
- `tool` hook: `tasks` (start/add/update/show/clear_done; `tasks.json` + readable `tasks.md`; done requires
  a note; a task started more than 3 times becomes blocked) and `memory` (save kinds me/goal/status/next/
  decision/lesson/fact with dedupe, caps and `(guess)` tags; forget; show). Secrets are refused. The tool
  helper is imported from `@kilocode/plugin/tool` (Kilo installs it from `~/.config/kilo/package.json`);
  if that fails everything else still works and the failure is logged.
- `tool.execute.after`: every `task` (helper) result is saved to `reports/`; edited files are collected for
  the journal; single tool outputs over 16,000 characters are cut.
- `experimental.chat.messages.transform`: shortens the oldest completed tool results (keeps 700 chars of
  the start and 500 of the end) when the estimate exceeds window - tool definitions - system prompt -
  output reserve. Window from `settings\model-context.txt` (written by the launcher/installer).
- `event`: session.idle -> nudge (max 3 per user message) or journal entry; session.compacted -> summary
  saved to `handoff.md` and memory reloaded.
- GitHub backup: memory folder only, one private repo `kilo-memory-backup`, debounced 3 minutes, secret scan
  before every upload, creates the repo if it was deleted. Project folders are never touched.

## Engines and models (2026-12-17)
- models.json entries have `engine` = unsloth (default) or ninfer. NInfer: `folder`, `file`, `model_id`, `port`
  (8080), started by `Start-NInfer` in start-ai.ps1 with a mode ladder fast (dflash2) -> balanced (mtp) ->
  standard, remembered in settings\gpu-mode.txt. On the 16 GB card "fast" doesn't fit; "balanced" does.
- models.ps1 writes one Kilo provider per engine (`unsloth/...`, `ninfer/...`).
- `thinking_budget`: Unsloth -> `--reasoning-budget N`; NInfer -> `--default-thinking-budget N` plus
  `--reasoning-loop conclude`, `--thinking-budget-message`, `--default-reasoning-effort medium`.
- After a model loads, Start AI sends one tool-call request (thinking off) and warns if no tool call comes
  back; picture support and context are taken from the server's /v1/props when it reports them.
- Pictures: Unsloth often puts the picture reader (mmproj) on the processor although it fits on the card; one screenshot
  then took 77 s instead of 3-4 s (Muse, 2026-12-26), shown in Kilo as "considering next steps". start-ai.ps1 adds
  --mmproj-offload when the model's last llama-server log (same context) shows 1 GB would stay free (Test-PicturesFitOnCard
  in models.ps1). It works from a model's second start on. An mmproj flag in "extra" in models.json wins.
- add-model.ps1 reads the Hugging Face model page: chat template (tool support -> warn/refuse, thinking),
  mmproj (vision), context_length (cap), and writes default extras (team: --parallel 2 --cache-ram 4096;
  simple: --cache-ram 2048; "-A3B" MoE: --moe-cache-mib 0) and thinking_budget 2048.

## Speed rules (added 2026-12-17 after the "Gear City" test: ~50 hours for one 3D page)
- `system/tools/page-check.mjs` + plugin tool `page_check`: hidden Edge/Chrome, own temp profile, below-normal
  priority (inherited from node), 800x450, software WebGL unless `--gpu`, hard time limit, kills its own
  process tree by PID (`taskkill /PID /T /F`) and deletes the profile. Prints load/errors/console/failed
  downloads/eval results.
- `tool.execute.before` refuses (throws) commands that start a browser directly (`--headless`,
  `--remote-debugging-port`, `msedge.exe <url>`, `start msedge`, node scripts that contain `msedge`), or that
  kill browsers by name (`Stop-Process -Name msedge` also closed the user's own windows).
- `experimental.session.compacting` sets `output.prompt` to `system/rules/compaction.md` (<=250 words).
  Kilo's own format ("Objective / Important Details / Work State / Next Move / Relevant Files") was shown in
  the chat after every compaction and ran to 10-20k characters.
- Helper results over 4,000 characters reach the coordinator as start + end + the saved report's path.
- tasks: "T3 Shops" == "Shops" (number/punctuation/case ignored); `start` with the same request = no-op.
- Builder steps 35 -> 40. Prompts: one builder diagnoses AND fixes; fix as soon as the cause is known;
  report at ~step 30; edit tool, never whole-file rewrites; files under ~500 lines; one-file deliverables
  are built from src\ parts with a build script; NOTES.md per project; looks are judged by the user,
  never by screenshot hunting; briefs and reports under 250 words.
- What went wrong in the test (for reference): one 160 KB HTML file that every helper had to grep around;
  builders spending all 35 steps on diagnosis and probes; diagnosis and fix split across helpers; a
  hand-made CDP harness relaunching software-rendered Edge (90% CPU, starving the model, ~78 s boots,
  left running, one tool call hung for hours); briefs of 700-1,400 words; long compaction summaries;
  T9-T16 duplicating T1-T8.

## Quality pass (2026-12-17, after the second Gear City test)
- ROOT BUG: Kilo copies a native agent's plain `edit: "deny"` onto every subagent it starts
  (KiloTask.inherited in Kilo 7.8.40). The coordinator overrides the native "code" agent, so since v2 every
  builder ran WITHOUT edit/write tools and wrote files with PowerShell here-strings (silent failed edits,
  steps run out). Fix: coordinator `edit: { "*": "deny", "*.coordinator-never-writes": "allow" }` (in
  kilo.jsonc AND models.ps1). Kilo treats "deny all + a path allow" as an allowlist and does not pass it down.
  Check after any Kilo update: in kilo.db, builder sessions' `permission` must not contain an edit deny.
- builder.md: stop and report "NO EDIT TOOL" instead of working around it; the plugin flags such a report to
  the coordinator as a setup fault.
- "Done" now means the user's acceptance checks passed: the coordinator writes 2-4 provable checks per task,
  the plugin refuses `done` for a builder-changed task in a job of 3+ tasks until a checker PASS came after
  the last builder, and a final checker pass covers the whole request. No "complete" for unchecked work.
- The checker takes ONE page_check screenshot and looks at it (Qwen 4 reads pictures) to catch plain breakage
  (blank, floating, overlapping, missing); taste stays with the user.
- Briefs keep the user's quality words; moving parts derive their speed from their driver; things on moving
  parts are attached to them.
- thinking_budget 2048 -> 4096 (reasoning hit the cap on ~20-25% of builder steps); sampling from the model
  maker (Qwen 4 / 3.8 thinking: temperature 1.0, top_p 0.95, top_k 20, min_p 0; Gemma 4: 1.0 / 0.95 / 64),
  written as model `options` in kilo.json. Builder steps 40 -> 50, checker 20 -> 25.
- The memory block in the system prompt is no longer rebuilt after each task/memory change mid-chat (that
  forced the model server to re-read the whole chat); it is rebuilt after compaction.

## Smarter checks (2026-12-17, after reviewing a test run)
The run was much better (checker after every part, builders used the edit tool), but a builder called a
visible fault "by design" in its report and notes, its own test skipped exactly that case, the checker
repeated "documented as by-design" and passed, and the coordinator marked it done. General fixes:
- Plugin quotes warning words from builder/checker reports back to the coordinator ("by design", "not
  checked", "skipped", "approximation", "no longer ..."). A checker PASS that excuses a problem does not
  count as a PASS for the done rule.
- Checker: tries to break the work (loopholes in the builder's tests, one independent check of the riskiest
  claim, NOTES.md is the builder's word not the user's), aim 18 steps.
- Briefs: at least one check of the REAL result, no "by design" exceptions. Builder/solo: never hide a
  problem, never write tests that skip the hard case, test the real program.
- Prompts are kept free of project-specific know-how (no examples from any one test project).

## Audit (2026-12-21, from the history of the first Blitzkrieg run: 32 helper chats, 1,375 requests)
- **The sticky cuts never stuck.** Kilo 7.8.40 calls `experimental.chat.messages.transform` with an EMPTY input
  (`{}`), so the plugin used a fresh state for every request; the old self-test passed the chat id itself and hid it.
  The id now comes from the messages (`info.sessionID`). Replaying the run's chats: requests that change the
  start of the chat (= the server re-reads nearly everything, ~30 s here) 940 -> 262.
- **Size is measured, not guessed.** Each answer carries the server's real token count; `calibrate` learns this
  chat's fixed part and characters per token from it (code is 2.4-2.9, the old fixed 3.2 was too optimistic). Requests
  close to the compaction point in the same replay: 319 -> 36.
- Three cuts now: old thinking, then the middle of old results, then nearly all of very old results. The newest
  5 messages keep their results whole unless nothing else is left.
- **A summarised helper lost its brief** and used the main chat's summary rules ("do not list file facts, code
  details, helper briefs"). Helpers now use `rules/compaction-helper.md`, and get their brief (word for word), the files
  they changed and the commands they ran back in the system prompt.
- **Reports said "no files changed" after 9-15 edits.** The plugin adds what it recorded (files, last commands with
  exit codes, "untested" if nothing ran after the last edit) under every builder report, and explains empty reports.
- **Step limits cut working builders off** (one made six fixes and never got to compile them). Limits are now a safety
  net: builder 250, researcher/checker 60, main chat 200. Looking without acting is caught by reminders instead:
  25 look-ups in a row after the last change or run. (Keep the 18-call rule for builders that changed nothing: it worked.)
- Tasks sent as JSON text are stored as their words; goal/status in memory.md fill themselves in from the task list
  until the AI or user writes them; a task that gets blocked is saved as a lesson.
- `LLAMA_ARG_THINK_BUDGET_MESSAGE` (set by start-ai.ps1): the model is told to write down its decision when the thinking
  cap is hit, instead of being cut off mid-sentence. Not yet confirmed on this PC's server.
- Testing against the real Kilo: `npm pack @kilocode/cli-linux-x64@<version>` runs in any Linux container with a small fake
  OpenAI server. Do this after a Kilo update: hook inputs can differ from what a hand-written test assumes.

## Review of the live run (2026-12-23, read from the running chats)
Compared with before the audit: input re-read uncached 56 % -> 19 %, helper summaries 15 in 32 -> 1 in 10. New general faults:
- **A stopped helper left nothing.** Reports were saved only when the helper's call completed. Two were stopped in a row
  (36 and 59 minutes of work); the third was briefed with a theory the second had disproved. Now the plugin keeps
  `reports/<time>-<agent>-unfinished.md` up to date while a helper works (its own short texts, files, commands) and removes it
  when the real report arrives. The stopped call, the main chat's memory block and new helpers' background all point to it.
- **More room, fewer re-reads** (2026-12-26, from 29 real chats). Kilo summarises at the window minus the output limit (49k of 65k,
  82k of 98k), not at `threshold_percent`; the plugin now uses that room. Models with much room are cut deeper, so less often. The
  "four cuts in eight steps" rule changed nothing any more and is gone. Qwen 4 on this PC: context 98304, `--ubatch-size 2048`
  (Unsloth picked 512 or 1024 by itself) and `--fit-target 1536`; without the last two it failed once at this size.
- **Invented file lines** (2026-12-26). When the plugin shortened an old file reading, it broke off mid-line. The model filled
  in the missing lines from imagination, its edit failed, and it called the read tool "stale". Shortened readings now end on
  a whole line and say which line numbers are missing, and a missed edit is told to read just those lines again.
- **Summaries that never finished** (2026-12-26). `--reasoning-budget` has no effect on Muse (tested: 300 changes nothing),
  and one summary thought through all 16,384 tokens in 5.5 minutes, so Kilo started over. The plugin's `chat.params` hook now
  gives the compaction agent `reasoningEffort: low` and at most 6,000 tokens; normal steps are untouched.
- **Old pictures and weak cuts** (2026-12-26). Screenshots the AI opened were never removed and not counted: 24 of them
  were over a quarter of one chat, and every re-read looked at all of them again. They now count (1,000 tokens each) and
  go with older results; the user's own attached pictures stay. A cut that leaves the chat above 75% of the budget is
  the last one before the summary. Replay of that run: 11 re-reading cuts -> 9, a quarter fewer tokens re-read.
- **Cuts that no longer help.** Late in a long chat only things that can't be cut are left, so the cuts moved on nearly
  every request (21 of 31), about a minute of re-reading each. After 4 moves within 8 steps they stop; the chat reaches
  Kilo's own compaction point and is summarised once. `HARD_LIMIT` keeps requests inside the window regardless.
- **Kilo stops a command after 2 minutes.** Builds, installs and tests without a limit now get 30 minutes, a command
  that was stopped gets 3x as long the next time, and the output says it was the limit and not a failure.
- **The 18-call rule hurt bug hunts.** It no longer refuses anything when the brief asks to find a cause.

## The main chat does the work (2026-12-25, from 144 jobs of the coding suite: 24 jobs, 3 models, with and without the system)
What the numbers said (one run each, so small differences are chance):
- Points with / without the system: 95.7 / 95.0, 94.2 / 87.7, 88.0 / 89.1. Minutes: 218 / 85, 338 / 147, 418 / 251.
- The builder alone took about as long as the plain chat took for the whole job. The rest was planning, briefing, the task list
  (904 calls in 72 jobs, each a round trip) and 115 checker chats (218 minutes).
- 14 of the 115 checks reported a fault, some of them not real (a port that was taken, the page tool answering `{}`). 16 of about 72
  jobs passed the checker and still had a fault: it repeated the easy tests.
- A script with ten small wishes went through 5 builders and 6 checkers: 42 minutes, against 3 for one chat.
What changed:
- The main chat has all tools and does small and medium jobs itself. Builders are for jobs that don't fit one chat. The old
  allow-list (no edits, read-only commands) is gone from kilo.jsonc and models.ps1.
- `craft.md` holds the working rules once (list every rule in the request and the project's documents, keep normal use working,
  real-world input, tests that must be able to fail, compare two versions by script). coordinator, solo and builder share it.
- One checker at the end, only where a mistake is costly or easy to miss. It is told to skip what was already proven. A part made by
  a builder in a job of 3+ tasks still needs its PASS (the main chat did not see that work).
- `tasks`: several tasks in one call (`ids`); answers no longer repeat the request; closing the last task shows the user's words
  once more to compare with. The first edit after "check/review/explain ..." is refused once.
- After a summary the main chat gets the list of files it changed and commands it ran, as helpers do; `compaction.md` keeps findings.
- `page_check`: a check written as a function is called (it used to answer `{}`, which checkers read as "could not test"); real
  `click`, `type`, `press`, `reload()`; `size` for a phone.
- The verify skill is gone: it repeated the checker's own instructions and was loaded in nearly every check.
First round with it (Muse, 24 jobs, fingerprint efd0ffa9): 96.7 points in 117 minutes, before 95.7 in 218, plain Kilo 95.0 in 85. No helper was
used in any of the 24 jobs. 45 of the 117 minutes went into one job: 29 minutes of preparing for letters nobody uses before the first run.
Hence "first make it run" in craft.md and a reminder in the plugin (20, 40, 70 steps and no file of the result yet). "Write tests, the code
is right, don't change it" no longer counts as a wish to only look. Not proven yet: other models, and jobs that need helpers.

## Tests
`node system\tests\test-plugin.mjs` - temp folder, a stand-in for the tool helper, fake `gh` (a node script,
so it runs on Windows too). Covers tasks, memory tool, helpers, reports, journal, nudges (including the
typed-while-pending case), compaction, shrinking and the backup with secret scan.

## Lessons from real use (version 1)
- Unsloth reported an 8,192-token window; with ~5k tokens of rules that left no room and caused constant
  "ran out of output". Now the launcher starts the model with an explicit `--context-length`.
- The model edited files when asked only to audit or compare. Now the coordinator has no edit permission.
- Auto-creating a GitHub repo for every folder tried to upload a game folder. Removed: memory-only backup.
- Kilo Desktop runs the plugin in its own internal folders (`...\Kilo Desktop\plugins\...` = ignored,
  `...\Kilo Desktop\chats\session-*` = "general").
- Compaction needs room: threshold 70 %, reserved 12000; starting earlier caused a "compaction exhausted" loop.
- Qwen often stopped after announcing a step or right after a compaction; the nudge handles it.

## Qwen 4 tuning on this PC (RTX 5070 Ti 16 GB, 32 GB RAM), measured 2026-12-10
- `--parallel 2 --cache-ram 4096`: coordinator + one helper stay cached; repeating an 11k-token prompt takes 0.2-0.6 s instead of ~21 s.
- `--moe-cache-mib 0`: the expert cache would be 60-90% faster (72-107 t/s) but drops free RAM to 0.5-2.7 GB with commit near the limit. Off = 38-59 t/s with ~4.8 GB RAM free. Revisit with more RAM.
- Never start the model or Kilo as a child of the Claude app: an app update closes them.

## After benchmark run 2 (2026-12-18, benchmarks/sheetcalc: 100/100 in 81 min, 8 builders + 7 checkers)
- The read tool shows lines as `N: text`. Content that itself starts with "1: " (a required "1: DONE" format)
  was taken for line numbers: briefs lost the numbers, builders "verified" by eye, ~10 min of rework in both
  runs. Builder/checker/solo/verify/write-brief now say the prefix is not in the file, check exact text with
  `Get-Content -Raw`, and put required text in a fenced block.
- Plugin: a builder whose only edits were .md/.txt files (notes, reports) no longer cancels an earlier checker
  PASS (per-helper edits are tracked by the helper chat id in the task result, `<task id="ses_...">`).
- Checker: tests or graders found in the folder are evidence, not the spec ("no test covers that" is no PASS).
- Coordinator: small related tasks on the same few files go to one builder + one checker (run 1 did that:
  45 min; run 2 did one pair per item: 81 min). Says so when the folder doesn't match the user's description,
  and leaves graders/answer keys alone.
- Windows probe tips for helpers: pipe scripts into `node --input-type=module -` (PowerShell strips quotes
  from `node -e`), import with pathToFileURL (spaces), write data files with `[IO.File]::WriteAllText`
  (Set-Content -Encoding UTF8 adds a BOM).
- Benchmarks: `benchmarks/README.md`.

## After benchmark run 3 (2026-12-18: 100/100 in 49 min, 4 builders + 1 checker, but 3 helpers compacted)
- Kilo sends the model's earlier thinking back with every request (a step with 4,096 thinking tokens made the
  next request 4,190 tokens bigger). Thinking was the largest part of each helper's chat (~70-80k characters).
- Plugin: before each request, thinking from older steps is dropped (oldest first, the newest 2 steps keep it)
  once the chat nears Kilo's compaction point (70%); the target is now 62% of the window instead of
  "window minus output reserve". The cut point is remembered per chat and only moves forward, so the
  model server's prompt cache stays valid; it resets after a compaction.
- A single tool output over 16,000 characters keeps its start AND end (test summaries are at the end).
- Builder/checker: short command output (`| Select-Object -Last 20`), read only the lines needed.

## After the first big run with another model (2026-12-23, Muse Glimmer 1.5: 34 min, 4 builders + 3 checkers)
- "It can't be built" was never tried: a report said "unlikely", the next brief said "cannot". Plugin: a brief that gives up on
  something in favour of a replacement is refused unless it has a ``TRIED: `command` `` line that a helper really ran (at most
  2 refusals per chat, then the helper is told to try first). Words from the user's request and "if it can't ..." are left alone.
- The next run got past that rule with other words ("too old - remake, don't port it"). Plugin: the second rule looks at what was
  done, not at what is written. On a job of 3+ tasks in a folder with more than 200 files and source code (or, in a smaller one,
  when the brief talks of a remake), the first builder is refused until a helper really built or ran something there (`tried` in
  tasks.json, taken from the recorded commands). Looking up a version, a syntax check, an install or a missing tool is no try; a
  failed build is one. A brief with a `TRY FIRST:` line goes out. At most 2 refusals per chat, then the order is added to the
  brief. After a try, or once a builder has worked on the list, the choice is free.
- The third run did try, for two minutes: an old project file, one source file, nothing repaired, "won't build". Changes:
  - Our own reminders pushed it to stop ("no file changed yet, stop investigating"). Helpers that try existing code get none, a
    build or run now counts as progress for every builder, and the texts no longer offer "report what blocks you" as the way out.
  - A try counts when it ran without errors, or when something was repaired after an error and it was run again (`tries`, `tried`
    in tasks.json). A failed try gets one line in the helper's own chat: the error names the next step. If the next brief gives
    up anyway, the coordinator is asked once; the same brief sent again goes out.
  - A brief without task numbers is measured by how many open tasks its words cover (half of a task's own words).
  - Wishes that are in no task are added to each builder's brief, so nothing depends on the model copying them.
- A checker ended its test by stopping every Python program on the PC. Plugin: before a command that stops programs (by name,
  path, port or number), Windows' process list is read. Only programs that a helper's command started may be stopped, or ones the
  user's request asks to close; otherwise the command is refused and the helper's own numbers are named. Costs about a second, only
  for such commands. Not seen: a stop inside a script file, and a program of the user that lost its parent and appeared at the
  very moment a helper's command ran.
- Checkers got a shortened request, once with "FAIL only if ...". Plugin: every checker brief now ends with the user's request
  word for word, plus what they said later (`later` in tasks.json).
- One PASS ticked off every task in progress. Plugin: with several tasks in progress each needs its own `T3: OK` line; an OK
  counts even when another task fails. Missing lines are asked for once, then the overall verdict counts with a warning.
- Checkers ran only the builder's own test modes, so a menu that closed the program on a click passed. Checker reports now need
  a `LIKE THE USER:` line. The plugin sees that the line is there, not whether it is true.
- All seven goals went to one builder because the model called the job small. Plugin: with nothing built yet, or more than 200
  files, a builder brief may cover at most 3 tasks that no builder has worked on (2 refusals per chat, then it goes out with a
  warning). Small existing projects may still be batched, and so may fixes to tasks that were already built.
- Only the numbered goals became tasks. Plugin: `start`/`add` list the parts of the request that no task mentions, and once more
  before the last task is closed. It is word matching: it can list a line too many, and the model decides.

## For any kind of project (2026-12-23, after the user asked not to lean towards games)
The rules above came from one kind of test: a big old program and a long request. Tried on an app, a website, a script and small
fixes they got in the way, so:
- "Try the original first" now only holds back a brief that REPLACES what is there. Work that keeps it (a feature, a fix, a page) is
  never refused; in a folder with more than 200 files the builder is asked to run it once before the first change. A rewrite the
  user asked for in so many words is their choice; "you may rewrite it" is not such an ask.
- "It can't be done" no longer reacts to lines about how a program behaves ("guests can't use it, show a message instead").
- Up to 6 tasks from a short request (under 1200 characters) go to one builder, with the order to do them one by one. Longer
  requests and more tasks are still split into parts of 3.
- Checkers are told how to use a page, a script or a library like the user would, and get the user's wishes that no task holds
  (ALSO ASKED). In the third run the result ignored "use the files in ..." and neither checker said so.
- page_check: a helper ran it seven times because answers were cut at 500 characters and a run that hit the 90 s limit lost
  everything. Now answers go up to 2500 characters and say when they are cut, the limit can be raised (`limit`, up to 1800 s, and
  `wait` too), and a run that hits it keeps its answers, names the check that hung and still takes the picture.
- Listing or copying a build script no longer gets the half hour that running one gets.
- Agent and skill texts: examples from games and 3D scenes replaced by general ones. New for the coordinator: never make the product
  easier only so that a check can pass (seen: the program was softened because a test script could not finish it).

## Problems a less capable model brought out (2026-12-24, tests with a new local model; none is about that model)
- Start AI's tool check switched thinking off, Kilo leaves it on. A model that passed 14 of 14 tool checks with thinking failed the
  quick one 4 of 4 times. Now it is asked like Kilo asks: thinking on, its own sampling settings, room for its thinking budget, and
  two tries before the warning. "Still thinking when the room ran out" is reported as unclear, not as a warning.
- Kilo's write tool takes Git Bash's `/f/x` for a folder `f` on the current drive, writes `F:\f\x` and reports success; edit does not
  find the file at all. Plugin: `/f/...`, `/mnt/f/...`, `/cygdrive/f/...`, `/F:/...` and `/tmp/...` are turned into the Windows path
  before the file tools, the command's work folder and page_check see them. Only on Windows, and only for drives that exist.
- A command in Git Bash that hits its time limit leaves its programs running: Git Bash does not list them as children of its shell,
  so Kilo's clean-up misses them (repeated with `sleep`: it ran on). Plugin: each command carries its own number in its environment
  (`MEMORY_SYSTEM_CALL`); after a command was stopped, the Git Bash programs with that number are ended, by process number. Commands
  that end normally are left alone, also when they started a server. Not covered: a program started with Start-Process in PowerShell.
- The same fault gave the model only "Unknown: ChildProcess.kill". It now reads that the time limit stopped the command. A search of
  a whole drive gets no extra time when it is repeated; the model is told to search a smaller place.
- The coordinator took "a rule prevents you" for a broken setup: it tested the shell, read settings files, tried to write the program
  itself, and sent a helper to make the task list, which helpers cannot do. Now a refused call says that it is normal and what the
  next step is, a brief that only asks for the task list is refused once, and the coordinator's text starts with the difference
  between `tasks` (its list) and `task` (send a helper) and the order of the first calls. `pwd`, grep, head, tail and wc are allowed.

## The user's screen, mouse and keyboard

Seen: a desktop program was tested on the screen the user was using, and a monitor stopped taking clicks. `craft.md` now says to test
in a window and ask first. The plugin refuses commands, and scripts they run, that move the real mouse, type keys or change the screen
mode, unless the user writes "you may use my mouse and keyboard". It cannot see a program going full screen by itself.
