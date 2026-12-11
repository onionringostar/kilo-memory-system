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

    # Look up which versions (quantizations) the model really has, so the default is one that exists
    $found = @()
    try {
        $info = Invoke-RestMethod -Uri "https://huggingface.co/api/models/$Repo" -TimeoutSec 15
        $found = @($info.siblings | ForEach-Object { $_.rfilename } | Where-Object { $_ -match '\.gguf$' -and $_ -notmatch 'mmproj' } |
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
    $big = $Repo -match '(?i)(2[0-9]|3[0-9]|4[0-9]|[5-9][0-9])b'
    if (-not $Mode) { $Mode = Ask "Mode: 'team' (Coordinator + helpers, for strong models) or 'simple' (one assistant, for smaller models)" ($(if ($big) { "team" } else { "simple" })) }
    if ($Mode -notin @("team", "simple")) { throw "Mode must be team or simple." }
    if ($Context -le 0) { $Context = [int](Ask "Memory size in tokens (smaller = safer on the graphics card)" ($(if ($Mode -eq "team") { "65536" } else { "32768" }))) }
    if (-not $Label) { $Label = Ask "Name shown in menus" (($Repo -split "/")[-1]) }

    $entry = [pscustomobject]@{ label = $Label; repo = $Repo; variant = $Variant; context = $Context; mode = $Mode; vision = $false }
    $cfg.models | Add-Member -NotePropertyName $short -NotePropertyValue $entry
    $file = Join-Path $Root "settings\models.json"
    Copy-Item $file "$file.before-add-$short" -Force
    [IO.File]::WriteAllText($file, (ConvertTo-Json -InputObject $cfg -Depth 10), $Utf8)

    Say ""
    Say "  Added '$Label' ($Mode mode, $Context tokens)." "Green"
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
