# Memory System for Kilo (local AI that remembers)

A zero-fuss add-on for **[Kilo](https://kilo.ai) Desktop** that gives any AI model, including models running
on your own PC:

- **Memory that never runs out.** Every chat starts already knowing about you, your project, and where you
  left off. Long chats are squeezed safely and a hand-off note is saved automatically.
- **A built-in helper team.** The main AI hands big jobs to a *researcher*, a *builder* and a *checker*, so
  its own memory stays clear and big requests get finished and verified instead of half-done.
- **A launcher for local Qwen 3.8 27B** (NInfer) with settings tuned for a 16 GB graphics card, and a
  one-click connector for **any model loaded in Unsloth Studio** (Gemma, gpt-oss, ...).

Everything is plain text files you can read and edit in Notepad. No cloud, no accounts and no database needed (GitHub backup is optional).

> Made by a hobbyist, for hobbyists. It was built and tested on Windows 11 with an RTX 5070 Ti (16 GB),
> Kilo Desktop (CLI 7.8), Qwen 3.8 27B in NInfer, and Gemma / gpt-oss in Unsloth Studio. Other setups
> may need tweaks - see [Known limits](#known-limits).

## Install (about 2 minutes)

1. Install **Kilo Desktop** and open it once.
2. Download this repository (green **Code** button -> **Download ZIP**), unzip it somewhere permanent,
   for example `C:\Tools\Memory System` or `F:\Projects\Memory System`.
3. Double-click **`Install or Repair.bat`**. It copies the settings into Kilo (your old Kilo settings are
   kept as `kilo.jsonc.old`).
4. Close Kilo completely and open it again.

If you move the folder later, just run `Install or Repair.bat` again.

## Use it

Open a folder in Kilo (one folder per project) and talk to the AI. That's it. The memory and helpers are
automatic.

### Option A - Qwen 3.8 27B in NInfer (local, fastest)
Needs NInfer with the `qwen3_8_27b.ninfer` model in its `models` folder.
Double-click **`Start AI.bat`**. It finds NInfer (asks once if it can't), starts the fastest mode that fits
your graphics card, opens Kilo and shows live speed in tokens per second. Keep the window open while you
work; close it to free the graphics card.

### Option B - any model in Unsloth Studio
1. Open Unsloth Studio and load a model. (Close the *Start AI* window first; both won't fit on the card.)
2. Double-click **`Use Unsloth Model.bat`**. The first time it asks for your Unsloth API key (it tells
   you where to find it).
3. Restart Kilo and pick the model marked **(Unsloth)** in the model menu.

Not every model copes equally well with tools and helpers. Gemma worked well in testing; a small gpt-oss
model was unreliable at editing files and using helpers.

## What you'll notice

| You do | It does |
|---|---|
| Start a new chat | It already knows you, the project and where you left off |
| Paste a huge request | It saves your exact words, makes a to-do for **every** requirement and doesn't say "done" until each one is built and checked |
| Chat gets long | Kilo squeezes it, a hand-off note is saved, work continues |
| Say "remember that ..." | It's saved for every future chat |
| Type `@researcher`, `@builder`, `@checker` | Calls that helper directly |

Your memory lives in the `memory` folder (created on first use; it stays on your PC unless you turn on the optional GitHub backup below):

- `memory\about-me.md` - about you (edit this first!)
- `memory\projects\<project>\memory.md` - goal, progress, decisions
- `...\handoff.md`, `...\journal.md`, `...\current-request.md` - written automatically

## Optional: automatic private GitHub backup

Double-click **`Set Up GitHub Backup.bat`** once. It installs Git and the GitHub tool if needed, signs you in
(a browser page opens), and then, automatically:

- backs up your whole `memory` folder to a **private** repository `kilo-memory-backup`;
- gives every **new** project you open in Kilo its **own private repository**, with a `README.md`,
  `docs/CHANGELOG.md` (what was done and when, written after each piece of work) and `docs/PROJECT-NOTES.md`
  (goal, status, decisions, next steps). The AI also keeps the README up to date as features get finished;
- uploads in bundles - at most one upload every few minutes, not one per edit.

Nothing is ever made public, and a standard `.gitignore` keeps `.env` files, keys and `node_modules` out.
To back up an **older** project too, put an empty file named `.kilo-github` in its folder and reopen it in
Kilo. Folders with more than 400 files, or that already have their own repository, are skipped on purpose.
To restore on a new PC: `gh repo clone <you>/kilo-memory-backup memory` inside the Memory System folder.
To switch it off, delete `settings\github-backup.json`.

## Known limits

- **Windows only** (the launchers are PowerShell/batch files). The Kilo plugin itself is plain JavaScript.
- The settings assume a **65,536-token context** and Qwen/NInfer on port 8080. Other models via Unsloth use
  whatever context Unsloth reports.
- The default model in `kilo.jsonc` is the local Qwen. If you only use Unsloth, pick the "(Unsloth)" model in
  Kilo's menu.
- NInfer's fast modes need a recent NVIDIA card; the launcher falls back automatically to lighter modes.
- The helper-team behaviour depends on the model. Big models do it reliably; small ones may do the work
  themselves instead of delegating.
- Not affiliated with Kilo, NInfer, Unsloth or Qwen.

## Troubleshooting

- *Kilo doesn't remember / helpers missing:* run `Install or Repair.bat`, restart Kilo.
- *"Start AI" can't start:* close programs using the graphics card (Unsloth Studio, games) and retry.
- *Something odd happened:* look at `system\plugin-log.txt` (created when the plugin runs).

**Full guide** (how it works, daily use, customising, adding helpers, troubleshooting): [`docs/GUIDE.md`](docs/GUIDE.md).
Inner workings for maintainers: [`system/HOW IT WORKS.md`](system/HOW%20IT%20WORKS.md). Self-test: `node system/tests/test-plugin.mjs`. License: MIT.
