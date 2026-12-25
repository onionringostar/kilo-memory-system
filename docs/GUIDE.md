# Memory System guide

## The idea in one paragraph

You only ever talk to one chat: the **Coordinator**. It knows you and your project because a short summary of
your memory is loaded before your first message. When you ask for work, it saves your exact words as a task
list, hands each task to a helper with a written brief, has another helper check the result by actually
running it, and reports back. Everything (tasks, reports, decisions, lessons) is saved to plain files by the
plugin, not by the AI remembering to do it, so closing Kilo, a long chat being squeezed, or switching models
never loses your place.

## Daily use

1. Double-click **Start AI.bat** and press Enter (main model). Wait until it says *Ready* and Kilo opens.
2. Open your project folder in Kilo. One folder per project.
3. Talk to the Coordinator in plain words.

You do the human part: try what it built, say what feels wrong, and answer the rare question that's genuinely
yours (deleting your stuff, publishing something, a real either/or choice). Everything else it decides.

Handy phrases:

- **"resume"** - carry on with the open tasks (works in a new chat too).
- **"what's on the task list?"** - shows open and finished tasks.
- **"remember that ..."** / **"forget ..."** - permanent memory.
- **"what's in your memory?"** - what is stored and how big it is.
- **"check ..." / "review ..." / "audit ..."** - a report only; nothing gets changed.

## The team

| Who | Does | Can change files? | Step limit |
|---|---|---|---|
| Coordinator | Does small and medium jobs itself; plans big ones and sends helpers. The only one you talk to | Yes | 200 |
| Researcher | Investigates, reads, searches, reviews | No | 60 |
| Builder | Makes one part of a big job and tests it | Yes | 250 (safety net) |
| Checker | Verifies against your words, PASS/FAIL with evidence | No; only where a mistake is costly or easy to miss | 60 |

There is also **Solo** (simple mode): one assistant that does the work itself. Start AI picks it
automatically for models marked `"mode": "simple"` in `settings\models.json` (smaller models are bad at
delegating). You can also pick it from Kilo's agent menu at any time.

## How it avoids loops and wasted room

- When you only ask to check, review or explain, the first attempt to change a file is refused.
- Each helper has a high step limit as a safety net against endless loops, and can't start helpers of its own.
- A task can be started 3 times. After that the task list blocks it and the Coordinator must ask you.
- A task can't be marked done without evidence, and with the last task Kilo has to compare the result with your
  own words once more.
- Kilo's repeat-detector stops the model repeating the exact same action.
- If the model stops halfway ("Let me now..."), the plugin nudges it to carry on, at most 3 times, never after
  a question and never when you only asked for a report.
- Only a summary of memory is loaded (about-me, project summary, open tasks, the last 8 decisions and
  lessons, the last 3 journal entries). Full files are read only when needed.
- Long procedures (writing briefs, project intake, audits) are skills that load only when used.
- Old tool output is shortened before the model runs out of room; the start and the end (where errors and
  test results usually are) are kept.
- Long helper reports are shortened for the Coordinator (the full report is saved), and the summary Kilo
  writes when a chat gets long is kept to about 250 words.
- The same task can't be added twice (also not as "T3 Shops" next to "Shops").

## Checking work without slowing your PC

Checks go from cheap to expensive, and stop as soon as something is proven: a syntax check (seconds),
then a tiny test script, then for web pages ONE run of the page checker. The page checker opens a hidden
browser at low priority, lists errors, and always closes it again - only the one it started, never your own
browser windows. Starting Edge or Chrome any other way is blocked. How something LOOKS is left to you: at
the end the Coordinator tells you what to look at.

You can run it yourself too:
`node "F:\Projects\Memory System\system\tools\page-check.mjs" "C:\path\to\page.html"`

The checker tries to break the work instead of just confirming it: it looks for tests that quietly skip
the hard part and checks the real result itself. The AI may not call a problem "by design": either it is
fixed or the final report says it is unfinished.

Big builds (games, 3D scenes, websites) are made of small files, each under about 500 lines, with a short
NOTES.md in the project folder. If you asked for one single file, a small build script joins the parts, so
fixes only ever touch one small part.

## Models

`settings\models.json` lists your models. Each has `repo` and `variant` (as Unsloth names them), `context`
(how many tokens it holds at once) and `mode` (`team` or `simple`). `primary` is the one Start AI uses when
you just press Enter. To add a model, copy a block, give it a new short name, and fill in the fields.

**Qwen 3.8 27B in NInfer** is in the list too (`"engine": "ninfer"`, `folder` = where NInfer is). Start AI
starts it on port 8080 in the fastest mode that fits on the graphics card (DFlash2, then MTP, then plain) and
remembers which one worked. On this PC it decoded at about 85-100 tokens per second.

**Thinking:** `thinking_budget` is the most tokens a model may think before it has to answer (Qwen 4 and
Qwen 3.8: 4096). 2048 cut the model off mid-thought on about a quarter of the builder's steps, so it was
raised. NInfer also stops thinking that goes round in circles (`--reasoning-loop conclude`). Choosing "max"
thinking in Kilo doesn't raise these caps.

**Sampling:** `sampling` holds the model maker's recommended settings (temperature, top_p, top_k, min_p).
Kilo sends none of its own for local models, so without them the model server's generic defaults were used.
Add Model fills them in from the model's `generation_config.json` when it can.

**Adding models:** `Add Model.bat` (or ask the Coordinator) looks the model up on Hugging Face, warns you if
its chat template can't call tools (Kilo can't work without them - home-made and "uncensored" versions often
can't), turns on picture support only if the model has it, keeps the context within what the model holds,
and adds the speed settings Qwen 4 was tuned with. Every time a model starts, Start AI runs a quick tool test
and warns you if it fails.

Qwen 4 35B is a "mixture of experts" model: big in total but only about 3B active at a time, so it runs well
even though part of it sits in normal RAM. 65,536 tokens of context is the starting point on this PC; if it
won't load, try 49152 or 32768.

## Memory files

All in `memory\` (plain text, editable in Notepad):

- `about-me.md` - about you. The AI adds lines under "Saved by the AI".
- `projects\<name>\memory.md` - Goal, Current status, Next steps, Facts.
- `projects\<name>\tasks.md` - the task list (the AI changes it through its tasks tool; `tasks.json` is the
  same list for the plugin).
- `projects\<name>\decisions.md`, `lessons.md` - newest last; older lines move to `-archive` files.
- `projects\<name>\reports\` - every helper report (newest 60 kept).
- `projects\<name>\journal.md` - one entry per reply. `handoff.md` - the summary from the last squeezed chat.

Lines marked `(guess)` were not confirmed. Things that look like passwords or keys are refused.

## Backup

`Set Up GitHub Backup.bat` turns on a private backup of the `memory` folder only. Restore on a new PC:
install the Memory System, then in its folder run `gh repo clone <you>/kilo-memory-backup memory`.

## Changing behaviour

- Coordinator rules: `system\agents\coordinator.md`. Helper rules: `system\agents\*.md`.
- Skills: `system\skills\<name>\SKILL.md`.
- Step limits and permissions: `system\kilo-config\kilo.jsonc`.
After editing, run `Install or Repair.bat` and start a new chat.

## Troubleshooting

- *No Coordinator in Kilo / no memory:* run `Install or Repair.bat`, restart Kilo.
- *"could not load the tasks/memory tools" in `system\plugin-log.txt`:* restart Kilo once (it installs its
  plugin package on start), then run `Install or Repair.bat` again.
- *The model is slow or runs out of memory:* lower `context` in `settings\models.json`, or pick a
  smaller model (add one with `Add Model.bat`).
- *It keeps asking for permission to delete:* that's on purpose. Deleting always asks.
