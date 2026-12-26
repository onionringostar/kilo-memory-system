# =====================================================================================
#  Add Model - adds another Unsloth model to settings\models.json so "Start AI.bat" can start it.
#  Double-click "Add Model.bat", paste the model name shown in Unsloth (for example
#  unsloth/Qwen4-35B-A3B-GGUF) and press Enter for everything else.
#  Command-line use:  add-model.ps1 -Repo owner/name [-Variant Q4_K_M] [-Context 32768] [-Mode team|simple] [-Label "My model"]
# =====================================================================================
param([string]$Repo = "", [string]$Variant = "", [int]$Context = 0, [string]$Mode = "", [string]$Label = "", [switch]$NoPrompt)
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "models.ps1")
function Say($t, $c = "Gray") { Write-Host $t -ForegroundColor $c }
function Ask($q, $d) { if ($NoPrompt) { return $d }; $a = (Read-Host "$q [$d]").Trim(); if ($a) { return $a } else { return $d } }

try {
    $cfg = Get-ModelSettings
    Say ""
    Say "  Add a model" "Cyan"
    Say "  In Unsloth, open the model's page and copy its name, like  unsloth/Qwen4-35B-A3B-GGUF" "Gray"
    if (-not $Repo) { $Repo = (Read-Host "Model name").Trim() }
    $Repo = $Repo.Trim().Trim('"') -replace '^https?://(www\.)?huggingface\.co/', '' -replace '[?#].*$', '' -replace '/(tree|blob|resolve)/.*$', '' -replace '/+$', ''
    if ($Repo -match '^(?i:models/)') { $Repo = $Repo -replace '^(?i:models/)', '' }
    if ($Repo -notmatch '^[\w.\-]+/[\w.\-]+$') { throw "That doesn't look like a model name (it should look like owner/model-name)." }

    $short = (($Repo -split "/")[-1]).ToLower() -replace '[-_]?gguf$', '' -replace '[^a-z0-9]+', '-'
    $short = $short.Trim('-')
    if ($cfg.models.PSObject.Properties.Name -contains $short) { throw "A model called '$short' is already in settings\models.json." }
    foreach ($e in $cfg.models.PSObject.Properties) {
        if ($e.Value.repo -ieq $Repo) { throw "That model is already in your list as '$($e.Name)' ($($e.Value.label))." }
    }

    # Look up which versions (quantizations) the model really has, so the default is one that exists.
    # Helper files (pictures: mmproj; speed-up drafts: dflash, mtp...) are not versions of the model itself.
    $found = @()
    $info = $null
    try {
        $info = Invoke-RestMethod -Uri "https://huggingface.co/api/models/$Repo" -TimeoutSec 15
        $found = @($info.siblings | ForEach-Object { $_.rfilename } | Where-Object { $_ -match '\.gguf$' -and $_ -notmatch '(?i)mmproj|(^|/)(dflash|dspark|mtp|draft|eagle)' } |
            ForEach-Object { if ($_ -match '(UD-)?(IQ\d_\w+|Q\d_K_\w+|Q\d_K|Q\d_\d|BF16|F16)') { $matches[0] } } | Select-Object -Unique)
    } catch {
        $code = 0; if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
        if ($code -eq 401 -or $code -eq 403 -or $code -eq 404) { throw "I can't find a model called '$Repo' on Hugging Face (check the spelling, or it may be private). Copy the name again from Unsloth." }
        Say "  (Couldn't look the model up online - using the usual version.)" "DarkGray"
    }
    $defVariant = "Q4_K_M"
    if ($found.Count -gt 0) {
        foreach ($pref in @("UD-Q4_K_M", "Q4_K_M", "UD-Q4_K_XL", "UD-IQ4_XS", "Q4_K_S", "Q5_K_M")) { if ($found -contains $pref) { $defVariant = $pref; break } }
        if ($found -notcontains $defVariant) { $defVariant = $found[0] }
        Say "  Versions available: $($found -join ', ')" "Gray"
    }
    if (-not $Variant) { $Variant = Ask "Which version (quantization)? Press Enter for the usual one" $defVariant }
    elseif ($found.Count -gt 0 -and $found -notcontains $Variant) { throw "That model has no version called '$Variant'. Available: $($found -join ', ')" }
    # What the model page says about it: chat template (tool support? thinking?), picture support, max context
    $template = ""; $maxCtx = 0
    if ($info -and $info.gguf) { $template = [string]$info.gguf.chat_template; if ($info.gguf.context_length) { $maxCtx = [int]$info.gguf.context_length } }
    $hasVision = [bool]($info -and @($info.siblings | Where-Object { $_.rfilename -match 'mmproj' }).Count -gt 0)
    $thinks = $true
    if ($template) {
        $thinks = $template -match '(?i)think|reasoning'
        if ($template -notmatch '(?i)tool') {
            Say ""
            Say "  WARNING: this model's chat template has no tool support." "Yellow"
            Say "  Kilo works by calling tools (reading and changing files), so this model will probably stall or fail." "Yellow"
            Say "  Models from 'unsloth/...' usually work; home-made or 'uncensored' versions often don't." "Yellow"
            if ((Ask "Add it anyway? (y/n)" "n") -notmatch '^(?i:y)') { throw "Not added (no tool support)." }
        }
    }
    if ($Repo -notmatch '^(?i:unsloth/)') { Say "  Tip: if a version from 'unsloth/' exists for this model, it usually works better with Kilo." "DarkGray" }
    $big = $Repo -match '(?i)(2[0-9]|3[0-9]|4[0-9]|[5-9][0-9])b'
    if (-not $Mode) { $Mode = Ask "Mode: 'team' (does the work, with helpers for big jobs, for strong models) or 'simple' (one assistant, for smaller models)" ($(if ($big) { "team" } else { "simple" })) }
    if ($Mode -notin @("team", "simple")) { throw "Mode must be team or simple." }
    if ($Context -le 0) { $Context = [int](Ask "Memory size in tokens (smaller = safer on the graphics card)" ($(if ($Mode -eq "team") { "65536" } else { "32768" }))) }
    if ($maxCtx -ge 8192 -and $Context -gt $maxCtx) { Say "  (This model holds at most $maxCtx tokens - using that.)" "DarkGray"; $Context = $maxCtx }
    if (-not $Label) { $Label = Ask "Name shown in menus" (($Repo -split "/")[-1]) }

    # Speed settings that every model needs (Qwen 4 was tuned with these on this PC):
    #   --parallel 2 + --cache-ram: the Coordinator and one helper both stay cached (no 20-second re-reads)
    #   --moe-cache-mib 0: for "A3B"-style models, keeps the expert cache from filling your RAM
    $extra = @()
    if ($Mode -eq "team") { $extra += @("--parallel", "2", "--cache-ram", "4096") } else { $extra += @("--cache-ram", "2048") }
    #   --ubatch-size 2048: the same models read long chats about 40% faster (measured); Unsloth picks 512 or 1024 by itself
    if ($Repo -match '(?i)-A\d+(\.\d+)?B') { $extra += @("--moe-cache-mib", "0", "--ubatch-size", "2048") }
    $entry = [ordered]@{ label = $Label; repo = $Repo; variant = $Variant; context = $Context; mode = $Mode; vision = $hasVision; thinking = $thinks; extra = $extra }
    if ($thinks) { $entry.thinking_budget = 4096 }
    # The model maker's recommended sampling settings (temperature etc.) from generation_config.json,
    # looked up in this repo first, then in the original model it was made from. Models think and code
    # noticeably worse with the wrong settings.
    $sampling = [ordered]@{}
    $sources = @($Repo)
    if ($info -and $info.cardData -and $info.cardData.base_model) { $sources += @($info.cardData.base_model) | Select-Object -First 2 }
    foreach ($src in $sources) {
        try {
            $gc = Invoke-RestMethod -Uri "https://huggingface.co/$src/resolve/main/generation_config.json" -TimeoutSec 15
            foreach ($k in @("temperature", "top_p", "top_k", "min_p")) { if ($null -ne $gc.$k) { $sampling[$k] = $gc.$k } }
            if ($sampling.Count -gt 0) { Say "  Recommended settings found ($src): $(($sampling.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ')" "Gray"; break }
        } catch {}
    }
    if ($sampling.Count -gt 0) { $entry.sampling = [pscustomobject]$sampling }
    $entry = [pscustomobject]$entry
    $cfg.models | Add-Member -NotePropertyName $short -NotePropertyValue $entry
    $file = Join-Path $Root "settings\models.json"
    Copy-Item $file "$file.before-add-$short" -Force
    [IO.File]::WriteAllText($file, (ConvertTo-Json -InputObject $cfg -Depth 10), $Utf8)

    Say ""
    Say "  Added '$Label' ($Mode mode, $Context tokens$(if ($hasVision) { ', can read pictures' }))." "Green"
    Say "  When it starts, Start AI checks that it can use Kilo's tools and warns you if not." "Green"
    Say "  Next time you run 'Start AI.bat' it will be in the list." "Green"
    Say "  Unsloth downloads the model the first time it starts (this can take a while)." "Green"
    Say "  Tip: if it won't load, lower the memory size for it in settings\models.json." "DarkGray"
} catch {
    Say ""
    Say "  Nothing was changed: $($_.Exception.Message)" "Red"
    if (-not $NoPrompt) { Read-Host "Press Enter to close" }
    exit 1
}
if (-not $NoPrompt) { Say ""; Read-Host "Press Enter to close" }
