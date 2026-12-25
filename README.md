# Memory System for Kilo (one chat that runs everything)

A personal add-on for **[Kilo](https://kilo.ai) Desktop** with local AI models. You talk to **one chat, the
Coordinator**. It remembers you and your projects, keeps a task list that survives everything, hands the
real work to a small helper team, checks the results, and only comes back to you when it's done or truly
needs you. You never copy anything between chats and never write a hand-off.

- **Remembers.** Every chat starts already knowing you, the project, the open tasks, past decisions and what
  failed before. Switching models changes nothing: memory is plain files, not tied to a model.
- **Coordinates.** The Coordinator can't edit files itself, so it always delegates: a *researcher*
  investigates, a *builder* makes one change, a *checker* verifies it by actually running it.
- **Doesn't loop.** Every helper has a safety limit on steps, helpers can't start helpers, and a task that fails three
  times is blocked and brought to you as a clear question instead of being retried forever.
- **Lean.** Only a short summary of memory is loaded into each chat; procedures load as skills only when
  needed; old tool output is shortened (keeping the errors at the end) before the model runs out of room.
- **Local.** Built for Qwen 4 35B in Unsloth on a 16 GB graphics card, with a smaller model in simple mode
  as an alternative.

Everything is plain text you can read in Notepad. Built for one Windows PC (RTX 5070 Ti 16 GB, 32 GB RAM).

## Install

1. Install **Kilo Desktop** and **Unsloth**, and download your models in Unsloth.
2. Put this folder somewhere permanent (it lives at `F:\Projects\Memory System`).
3. Double-click **`Install or Repair.bat`**. Your previous Kilo settings are saved in
   `%USERPROFILE%\.config\kilo\backups\`.

## Use it every day

1. Double-click **`Start AI.bat`**, press Enter for the main model (Qwen 4). It starts the model in Unsloth
   with the right settings, connects Kilo and opens it. Keep that window open; close it to stop the model.
2. In Kilo, open your project folder and talk to the **Coordinator**. That's it.

| You say | What happens |
|---|---|
| Something to build or fix | Your words are saved as a task list, Kilo does the work and proves each point; big jobs are split up and done with helpers; you get a short report |
| "Check / review / audit ..." | The researcher looks and you get a report. Nothing is changed |
| "resume" or "continue" | It carries on with the open tasks, even in a brand-new chat |
| "remember ..." / "forget ..." | Saved to (or removed from) permanent memory |
| "what's in your memory?" | Shows what is stored and how much room it takes |

## Starting from cold, and adding models

- **Cold start:** double-click `Start AI.bat` in File Explorer, press Enter for the main model, wait for "Ready", then talk to the Coordinator in Kilo (it opens by itself). Close the window to stop the model.
- **Another model:** tell the Coordinator "add the model owner/name" (copy the name from Unsloth), or double-click `Add Model.bat` and paste the name. Next time `Start AI.bat` lists it. Only one model fits on the graphics card at a time.

## Your files

- `memory\about-me.md` - about you (the AI adds to it; you can edit it)
- `memory\projects\<project>\memory.md` - goal, current status, next steps, facts
- `...\tasks.md` - the task list with your request word for word
- `...\decisions.md`, `...\lessons.md` - choices made and why; what failed and why
- `...\reports\` - every helper report; `...\journal.md` - a line per reply (automatic)
- `settings\models.json` - your models (add one by copying a block)

## Optional: private backup of your memory

Double-click **`Set Up GitHub Backup.bat`** once. Your `memory` folder (and only that) is then backed up to one
**private** GitHub repository, at most every few minutes. Project and game folders are never uploaded, and
the backup pauses if a memory file looks like it contains a password or key. To switch it off, delete
`settings\github-backup.json`.

## If something's wrong

- *Kilo doesn't remember, or the Coordinator is missing:* run `Install or Repair.bat`, restart Kilo.
- *Model won't start:* close the Unsloth app and any other "AI engine" window, then run `Start AI.bat` again.
  If it runs out of memory, lower `context` for that model in `settings\models.json`.
- *Something odd happened:* look at `system\plugin-log.txt`.

Full guide: [`docs/GUIDE.md`](docs/GUIDE.md). How it works inside: [`system/HOW IT WORKS.md`](system/HOW%20IT%20WORKS.md).
Self-test: `node system/tests/test-plugin.mjs`. License: MIT.
