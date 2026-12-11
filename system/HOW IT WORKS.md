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
| Agent prompts | `system\agents\*.md` | Referenced via `{file:}` in kilo.jsonc |
| Skills | `system\skills\*\SKILL.md` | write-brief, verify, project-intake, audit (loaded on demand) |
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
