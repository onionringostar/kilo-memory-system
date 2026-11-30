# Memory System guide

How it works, how to use it every day, and how to change or extend it. No coding knowledge needed for
sections 1-6; sections 7-9 are for tinkering.

**Contents:** 1 What it is - 2 Install - 3 Every day - 4 What gets remembered - 5 The helper team -
6 Models and the two launchers - 7 GitHub backup - 8 Customise and extend - 9 Maintenance and uninstall -
10 Troubleshooting - 11 How it works inside

---

## 1. What it is

Kilo Desktop is a coding assistant. By default each chat starts blank and forgets everything when it gets
long. The Memory System is an add-on (one Kilo plugin, one settings file and a few launcher scripts) that
fixes that for any model, including models running on your own PC:

| Problem | What the Memory System does |
|---|---|
| Every chat starts blank | Loads *who you are*, *what this project is* and *where you left off* into every chat |
| Long chats get "squeezed" and forget things | Saves the squeezed summary as a hand-off note and your big requests word for word |
| Local models stop half-way or think in circles | Nudges them to carry on, keeps their thinking short, stops runaway steps |
| "Message too long" crashes on small models | Shrinks old file contents before each request so it always fits |
| One AI doing everything fills its own memory | A team of helpers (researcher, builder, checker) does the heavy reading and checking |
| Losing your memory folder | Optional private GitHub backup of your memory and every new project |

Everything it stores is **plain text** in the `memory` folder. You can read and edit it in Notepad.

## 2. Install (2 minutes)

1. Install **Kilo Desktop** and open it once.
2. Put this folder somewhere permanent (for example `C:\Tools\Memory System`) - download the ZIP from
   GitHub and unzip it, or clone the repository.
3. Double-click **`Install or Repair.bat`**. It copies the settings into Kilo
   (`%USERPROFILE%\.config\kilo\`). Your previous Kilo settings are saved as `kilo.jsonc.old`.
4. Close Kilo completely and open it again.

Moved the folder, reinstalled Kilo, or Kilo stopped remembering? Run `Install or Repair.bat` again. It never
touches your `memory` folder.

## 3. Every day

1. **Pick your model** (section 6): double-click `Start AI.bat` for local Qwen, or load a model in Unsloth
   Studio and run `Use Unsloth Model.bat`.
2. **Open a folder in Kilo** - one folder per project, for example `C:\Projects\My Game`.
3. **Say what you want.** That is all. The AI already knows you and the project.

Handy things to say:

- "Remember that I'm vegetarian" - saved for every future chat (goes in `about-me.md`).
- "What do you remember about this project?"
- "Carry on where we left off" - in a brand-new chat.
- `@researcher ...`, `@builder ...`, `@checker ...` - call a helper yourself.
- A *check / audit / review* request gets you an answer and **no changes**. Say "fix it" when you want
  changes made.

Pressing **Stop** in Kilo is safe. Say "resume" or "carry on" later - the memory has the details.

## 4. What gets remembered

```
memory\
  about-me.md                  you: skills, hardware, how you like to work (edit this first!)
  projects\
    my-game\
      memory.md                goal, status, decisions and why, next steps (the AI keeps this tidy)
      handoff.md               where the last long chat left off (written automatically)
      journal.md               one entry per reply: what you asked, the result, files changed (automatic)
      current-request.md       your latest long request, word for word (automatic, shown for 24 hours)
    _folders.json              which folder belongs to which project
```

- **One folder in Kilo = one project.** Chats opened without a folder share a project called "general".
- Every chat starts with: `about-me.md`, the project's `memory.md`, the hand-off note, the saved request
  and the last few journal entries. Long files are trimmed to keep room for the work.
- The hand-off note is written by the AI from its own recollection, so it can be wrong. The AI is told to
  trust the project memory and the journal when they are newer.
- Edit any of these files in Notepad whenever you like; changes apply to the next new chat.
- Never put passwords or keys in memory files.

## 5. The helper team

The main AI is a *coordinator*. It hands jobs to helpers that work in a separate space and send back a
short report, so the main chat stays small:

| Helper | Does | Can it change files? |
|---|---|---|
| `researcher` | Reads and searches many files, investigates errors, looks things up | No |
| `builder` | Makes one clearly described change and tests it | Yes |
| `checker` | Runs the program or tests and reports PASS/FAIL | No |

Rules the coordinator follows (you can read and edit them in `system\rules\coordinator.md`):

- Big requests: every requirement becomes a to-do item; one feature at a time; the checker verifies it
  against your own words before the AI says "done".
- Audits and reviews go to the researcher, with file and line evidence for every problem.
- It does only what you asked: an audit ends with a report, not a pile of unrequested edits.
- It never ends a message by announcing what it will do; it either does it or asks you.

How well this works depends on the model. Large models delegate reliably; small ones sometimes do the
work themselves, and small models also invent problems in audits - treat their findings as leads to check.

## 6. Models and the two launchers

| You want | Do this |
|---|---|
| Local **Qwen 3.8 27B** in NInfer | Double-click `Start AI.bat`. It finds NInfer (asks once if it can't), starts the fastest mode that fits your graphics card, opens Kilo and shows live tokens per second. Keep the window open; closing it frees the graphics card. |
| Any model in **Unsloth Studio** (Gemma, gpt-oss...) | Close the Start AI window, load the model in Unsloth Studio, double-click `Use Unsloth Model.bat`, restart Kilo, pick the model marked **(Unsloth)**. |

Things to know about Unsloth:

- **Run the bat every time you load a different model or add one in Unsloth Studio.** It lists every model Unsloth
  has, registers all of them in Kilo's `kilo.json` (the old file is kept as `kilo.json.old`), and uses the real window
  size of the loaded model. Only the model loaded in Unsloth Studio can run, so load the one you pick first.
- The first run asks for your Unsloth API key (it tells you where to find it).
- If Kilo says "message too long", the window size is wrong. Create `settings\unsloth-context.txt`
  containing just the real number (for example `50944`) and run the bat again. Raising *Context Length*
  in Unsloth's model settings (65536 is good) helps big jobs a lot.
- Only one big model fits on a 16 GB card at a time.

## 7. GitHub backup (optional)

Double-click **`Set Up GitHub Backup.bat`** once. It installs Git and the GitHub tool if needed, signs you
in (a browser page opens and you type a short code), then:

- backs up your whole `memory` folder to a **private** repository `kilo-memory-backup`;
- gives every **new** project you open in Kilo its **own private repository** with a `README.md`,
  `.gitignore`, `docs/CHANGELOG.md` (what was done and when) and `docs/PROJECT-NOTES.md` (goal, status,
  decisions, next steps). The AI keeps the README current as features get finished;
- uploads in bundles - at most once every 3 minutes, not on every edit.

Rules it follows: repositories are always private; folders with more than 400 files, folders that already
have their own repository, and folders like Downloads or Desktop are skipped; `.env` files, keys and
`node_modules` are ignored. To back up an **older** project too, create an empty file named `.kilo-github`
in its folder and reopen the folder in Kilo.

Switch it off: delete `settings\github-backup.json`. Restore on a new PC: install the Memory System, then
inside its folder run `gh repo clone <your-name>/kilo-memory-backup memory`. Problems are written to
`system\plugin-log.txt`.

## 8. Customise and extend

Most changes are text files. **Changes to rules and helper prompts apply to new chats; changes to
`kilo.jsonc` and the plugin need `Install or Repair.bat` and a Kilo restart** (the installer copies them
from `system\kilo-config\` into Kilo).

| To change... | Edit |
|---|---|
| How the AI behaves (style, workflow, when to ask) | `system\rules\coordinator.md` |
| What helpers do and how they report | `system\agents\researcher.md`, `builder.md`, `checker.md`, and `system\rules\helper.md` |
| How compaction summaries are written | `system\rules\compaction.md` |
| What a new project's memory looks like | `system\templates\project-memory.md` (and `about-me.md` for new installs) |
| Model, context size, permissions, hidden tools, compaction settings | `system\kilo-config\kilo.jsonc` |
| How much memory is loaded per chat | `LIMIT` near the top of `system\kilo-config\plugin\memory-system.js` |

**Add a helper (example: a `writer`):**

1. Create `system\agents\writer.md` with its instructions (copy `researcher.md` and rewrite it).
2. In `kilo.jsonc`, under `"agent"`, copy the `researcher` block, rename it `writer` and point `prompt` at
   the new file. Keep `"mode": "subagent"` and `"permission": { "task": "deny" }`.
3. Add its name to the `HELPERS` list in `memory-system.js` (so it gets the short helper rules).
4. Mention it in the helper list in `coordinator.md` so the main AI knows when to use it.
5. Run `Install or Repair.bat`, restart Kilo.

**Use a different local model:** the memory and helpers work with any model Kilo can talk to. Add it as a
provider in `kilo.jsonc` (copy the `ninfer` block) and keep `limit.context` equal to the window the server
really uses, because the compaction math depends on it.

**Small windows (under about 50k tokens):** tool output limits in `kilo.jsonc` (`tool_output`) and the
plugin's per-request shrinking already protect you; the real fix is a bigger window.

## 9. Maintenance and uninstall

- **Logs:** `system\plugin-log.txt` (plugin events and errors), `system\logs\` (NInfer engine logs).
- **Self-test (needs Node.js):** `node system\tests\test-plugin.mjs` checks the plugin in a throw-away
  folder; run it after editing the plugin.
- **Backups of Kilo settings:** `kilo.jsonc.old` and `kilo.json.old` in `%USERPROFILE%\.config\kilo\`.
- **Uninstall:** delete `memory-system.js` from `%USERPROFILE%\.config\kilo\plugin\`, restore
  `kilo.jsonc.old` over `kilo.jsonc`, and delete this folder (keep `memory\` if you want your memories).

## 10. Troubleshooting

| Symptom | Fix |
|---|---|
| Kilo does not remember / helpers missing | `Install or Repair.bat`, restart Kilo (completely, not just the window) |
| "Message too long" | Start a **new chat**; check the window size (section 6); raise Context Length in Unsloth |
| The AI keeps stopping half-way | Say "carry on"; local models do this sometimes (the plugin also nudges them up to 3 times) |
| The AI changed things when you only asked for a review | Update to the latest version (older versions nudged it to carry on); say "review only, change nothing" |
| "Compaction exhausted" | Use the shipped `kilo.jsonc` settings (threshold 70%, reserved 12000) |
| Unsloth model says it changed files but nothing changed | Unsloth's own tools are intercepting Kilo's; start the model from Unsloth with tools disabled |
| `Start AI.bat` cannot start | Close programs using the graphics card (Unsloth Studio, games) and retry |
| No GitHub uploads | Read the last lines of `system\plugin-log.txt`; run `Set Up GitHub Backup.bat` again |
| The AI "remembers" something wrong | Open the project's `memory.md` / `handoff.md` in Notepad and fix or delete the line |

## 11. How it works inside

A short overview; `system/HOW IT WORKS.md` has the details for maintainers.

- The plugin (`system\kilo-config\plugin\memory-system.js`) hooks into Kilo. At the start of a chat it
  builds one memory block from your files and appends it to the system prompt; the block is built once per
  chat and reused unchanged so a local model's prompt cache stays valid.
- After every reply it writes a journal entry. When Kilo compacts a chat it adds the compaction rules and
  saves the summary as `handoff.md`.
- Before every request it shrinks the oldest tool results if the chat is near the model's window
  (`settings\model-context.txt`, written by the launchers), and it cuts any single huge tool result.
- If a local model stops after announcing a step, or its thinking is cut off, it sends a short nudge
  (at most 3 per request, never after a question or after you pressed Stop, never for helpers).
- Optional: debounced `git add / commit / push` into private GitHub repositories using `git` and `gh`.
- Errors are caught and logged; the plugin is written so it can never break Kilo.
