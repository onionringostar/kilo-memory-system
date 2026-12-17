---
name: add-model
description: Add another model (from Unsloth) to the user's model list, or change its settings. Use when the user says "add a model", "load/use model X", or names a Hugging Face / Unsloth model.
---
# Adding a model

The model list is the file `settings\models.json` in the Memory System folder (the folder that contains `system\` and `memory\`; its path is in the memory block paths above). Adding a model = adding one block there. You cannot edit files yourself: send the BUILDER with this brief.

```
TASK: Add a model to settings\models.json in <Memory System folder>.
Model name (repo): <owner/name exactly as the user gave it, e.g. unsloth/Qwen4-35B-A3B-GGUF>
Run: powershell -NoProfile -ExecutionPolicy Bypass -File "<Memory System folder>\system\add-model.ps1" -Repo "<repo>" -Variant "<variant, optional: leave the -Variant part out to let the script pick one that exists>" -Mode <team|simple> -Context <tokens> -NoPrompt
Choose Mode: team only for strong models of about 25B+ parameters; simple for smaller ones. Context: 65536 for team models, 32768 for simple ones.
DONE MEANS: the command prints "Added ..." and settings\models.json is still valid JSON containing the new block (show the block).
REPORT: the block you added. Do not change anything else.
```

If the script says the model has no tool support, tell the user plainly that Kilo will not work well with it and suggest the unsloth/ version of the same model if there is one.
Then tell the user, in plain words: the model is added; to use it, close Kilo AND the AI window, double-click Start AI.bat again and pick its number (the first start downloads the model, which can take a while; it reopens Kilo by itself). Only one model fits on the graphics card at a time. If they want it as the main model, change `"primary"` in settings\models.json to its short name (ask the builder to do that too).
If the user has no exact model name, ask them to copy it from Unsloth (the "owner/name" shown on the model).
