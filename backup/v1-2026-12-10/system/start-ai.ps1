# =====================================================================================
#  Start AI  -  starts your local Qwen 3.8 model (NInfer) with the best settings that
#  fit on your graphics card, waits until it is ready, then opens Kilo Desktop.
#  Run it by double-clicking "Start AI.bat". Keep the window open while you use the AI.
# =====================================================================================
$ErrorActionPreference = "Continue"
$Host.UI.RawUI.WindowTitle = "AI engine (Qwen 3.8) - keep this window open"

$Root      = Split-Path -Parent $PSScriptRoot          # ...\Memory System
New-Item -ItemType Directory -Force -Path (Join-Path $Root "settings") | Out-Null
# Where NInfer is installed: found automatically; if not found it asks once and remembers.
$NInferFile = Join-Path $Root "settings\ninfer-path.txt"
function Find-NInfer {
    $try = @()
    if (Test-Path $NInferFile) { $try += (Get-Content $NInferFile -Raw).Trim() }
    foreach ($d in (Get-PSDrive -PSProvider FileSystem).Root) {
        $try += (Join-Path $d "Programs\NInfer"), (Join-Path $d "NInfer")
    }
    $try += (Join-Path $env:USERPROFILE "NInfer"), (Join-Path $env:LOCALAPPDATA "NInfer")
    foreach ($p in $try) { if ($p -and (Test-Path (Join-Path $p "ninfer-serve.exe"))) { return $p } }
    return $null
}
$NInfer = Find-NInfer
if (-not $NInfer) {
    Write-Host ""
    Write-Host "  Can't find NInfer on this PC." -ForegroundColor Yellow
    Write-Host "  Paste the folder that contains ninfer-serve.exe (right-click pastes), then press Enter."
    Write-Host "  (No NInfer? Use 'Use Unsloth Model.bat' instead - it works with Unsloth Studio.)"
    $typed = (Read-Host "Folder").Trim().Trim('"')
    if ($typed -and (Test-Path (Join-Path $typed "ninfer-serve.exe"))) {
        $NInfer = $typed
        [IO.File]::WriteAllText($NInferFile, $typed, (New-Object Text.UTF8Encoding $false))
    }
}
if (-not $NInfer) { Write-Host "NInfer not found - nothing changed." -ForegroundColor Red; Read-Host "Press Enter to close"; exit 1 }
$Server    = Join-Path $NInfer "ninfer-serve.exe"
$Model     = Join-Path $NInfer "models\qwen3_8_27b.ninfer"
$Port      = 8080
$Context   = 65536                                     # must match "limit.context" in kilo.jsonc
$ModeFile  = Join-Path $Root "settings\gpu-mode.txt"
# Tell the memory plugin how big this model's window is (it keeps every request below it)
[IO.File]::WriteAllText((Join-Path $Root "settings\model-context.txt"), "65536", (New-Object Text.UTF8Encoding $false))
$LogDir    = Join-Path $Root "system\logs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $Root "settings") | Out-Null

function Say($text, $color = "Gray") { Write-Host $text -ForegroundColor $color }
function Test-Url($url) {
    try { Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3 | Out-Null; return $true } catch { return $false }
}
function Test-Anything($url) {   # true if anything at all answers on that address
    try { Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3 | Out-Null; return $true }
    catch { return [bool]($_.Exception.Response) }
}
function Open-Kilo {
    if (Get-Process | Where-Object { $_.ProcessName -like "*kilo*" -and $_.MainWindowHandle -ne 0 }) {
        Say "Kilo is already open - you can start chatting." "Green"; return
    }
    $base = Join-Path $env:LOCALAPPDATA "KiloDesktop"
    $exe = $null
    if (Test-Path $base) {
        $exe = Get-ChildItem $base -Filter *.exe -File -ErrorAction SilentlyContinue |
               Where-Object { $_.Name -notmatch "^(Update|Squirrel|uninstall)" } | Select-Object -First 1
        if (-not $exe) {
            $exe = Get-ChildItem $base -Filter *.exe -File -Recurse -Depth 1 -ErrorAction SilentlyContinue |
                   Where-Object { $_.Name -match "kilo" -and $_.Name -notmatch "^(Update|Squirrel|uninstall)" } |
                   Select-Object -First 1
        }
    }
    if ($exe) { Say "Opening Kilo..." "Green"; Start-Process $exe.FullName }
    else { Say "Now open Kilo Desktop from the Start menu." "Green" }
}

Say ""
Say "  ==============================================" "Cyan"
Say "     Starting your local AI (Qwen 3.8 27B)" "Cyan"
Say "  ==============================================" "Cyan"
Say ""

# Already running? Then just open Kilo.
if (Test-Url "http://127.0.0.1:$Port/v1/models") {
    Say "The AI engine is already running." "Green"
    Open-Kilo
    Say ""; Say "You can close this window." ; Start-Sleep 5; exit
}
if (-not (Test-Path $Server)) { Say "Can't find NInfer at $NInfer. Is it still installed there?" "Red"; Read-Host "Press Enter to close"; exit 1 }
if (-not (Test-Path $Model))  { Say "Can't find the Qwen model file: $Model" "Red"; Say "This launcher is for Qwen 3.8 27B in NInfer. For other models use 'Use Unsloth Model.bat'." "Yellow"; Read-Host "Press Enter to close"; exit 1 }
if (Test-Anything "http://127.0.0.1:8888") {
    Say "Note: Unsloth Studio is running. If it has a model loaded it is using your graphics card" "Yellow"
    Say "      memory, and Qwen may not fit. If startup fails, close Unsloth Studio and try again." "Yellow"
    Say ""
}

# ---- settings shared by every mode (these are the ones tested on your PC) ----
$common = @(
    "--host", "127.0.0.1", "--port", "$Port", "--model-id", "qwen3.8-27b",
    "--max-concurrency", "1", "--max-context", "$Context", "--kv-capacity", "$Context",
    "--kv-dtype", "rk4v4", "--gdn-state-fp16", "--prefill-cublas", "--prefill-chunk", "2048",
    "--max-pending-requests", "16", "--pending-timeout-ms", "600000",
    "--max-private-continuations", "8", "--max-shared-prefixes", "8",
    "--host-state-slots", "32", "--host-kv-mib", "8192", "--auto-prefix-grid",
    # Stop the model getting stuck "thinking in circles" (the old looping problem):
    "--reasoning-loop", "conclude", "--default-thinking-budget", "6144", "--default-reasoning-effort", "medium",
    # Show speed (tokens per second) in this window, updated every 2 seconds:
    "--log-stats-interval-ms", "2000"
)
# Fastest first; if it doesn't fit in graphics memory, the next one is tried automatically.
$modes = [ordered]@{
    "fast"     = @{ label = "Fast mode (DFlash2 speed-up + can read images)";
                    args  = @("--spec", "dflash2", "--draft-tokens", "7", "--lm-head-draft",
                              "--vision", "--vision-residency", "overlay") }
    "balanced" = @{ label = "Balanced mode (MTP speed-up + can read images)";
                    args  = @("--spec", "mtp", "--draft-tokens", "3", "--lm-head-draft",
                              "--vision", "--vision-residency", "overlay") }
    "standard" = @{ label = "Standard mode (can read images)";
                    args  = @("--vision", "--vision-residency", "overlay") }
    "basic"    = @{ label = "Basic mode (text only)"; args = @() }
}
$names = @($modes.Keys)
$start = 0
$memoryShort = $false
if (Test-Path $ModeFile) {
    $saved = (Get-Content $ModeFile -Raw).Trim()
    $i = [array]::IndexOf($names, $saved)
    if ($i -ge 0) { $start = $i }
}

$bestStart = $names[$start]
for ($n = $start; $n -lt $names.Count; $n++) {
    $mode = $names[$n]
    $out = Join-Path $LogDir "ninfer-$mode.log"
    $err = Join-Path $LogDir "ninfer-$mode-errors.log"
    Say "Loading the model - $($modes[$mode].label)." "White"
    Say "This usually takes 20-60 seconds..."
    $argList = @($Model) + $common + $modes[$mode].args
    $p = Start-Process -FilePath $Server -ArgumentList $argList -WorkingDirectory $NInfer `
         -NoNewWindow -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
    $ready = $false
    $t0 = Get-Date
    while (-not $p.HasExited -and ((Get-Date) - $t0).TotalMinutes -lt 10) {
        Start-Sleep -Seconds 2
        if (Test-Url "http://127.0.0.1:$Port/v1/models") { $ready = $true; break }
    }
    if ($ready) {
        Set-Content -Path $ModeFile -Value $bestStart
        Say ""
        Say "  READY - the AI is running in $($modes[$mode].label)." "Green"
        if ($memoryShort) { Say "  (This is the fastest mode that fits on your graphics card right now.)" }
        Say ""
        Open-Kilo
        Say ""
        Say "  Keep this window open while you use the AI. Close it to switch the AI off." "Yellow"
        Say "  (Closing it frees your graphics card, e.g. before using Unsloth Studio.)" "Yellow"
        Say "  Live speed (tokens per second) and requests show below:" "Cyan"
        Say ""
        # Show the engine's live log in this window (its speed report appears while the AI is working).
        $pos = @{}
        foreach ($f in @($out, $err)) { $pos[$f] = 0 }
        while (-not $p.HasExited) {
            foreach ($f in @($out, $err)) {
                try {
                    $fs = [System.IO.File]::Open($f, 'Open', 'Read', 'ReadWrite')
                    if ($pos[$f] -eq 0) { $pos[$f] = $fs.Length }   # skip the start-up lines already seen
                    if ($fs.Length -gt $pos[$f]) {
                        [void]$fs.Seek($pos[$f], 'Begin')
                        $sr = New-Object System.IO.StreamReader($fs)
                        $chunk = $sr.ReadToEnd()
                        $pos[$f] = $fs.Length
                        $chunk.TrimEnd() -split "`r?`n" | ForEach-Object { if ($_.Trim()) { Write-Host $_ } }
                    }
                    $fs.Close()
                } catch {}
            }
            Start-Sleep -Milliseconds 700
        }
        Say ""
        Say "The AI engine stopped. Details are in $LogDir" "Red"
        Read-Host "Press Enter to close"
        exit
    }
    if (-not $p.HasExited) { try { Stop-Process -Id $p.Id -Force } catch {} }
    $text = ((Get-Content $out -Raw -ErrorAction SilentlyContinue) + (Get-Content $err -Raw -ErrorAction SilentlyContinue))
    if ($text -match "runtime reservation requires|failed to pin|out of memory|cudaMalloc") {
        Say "  That mode doesn't fit in your graphics card's memory right now." "Yellow"
        $memoryShort = $true
    } else {
        Say "  That mode isn't supported here (details: $err)." "Yellow"
        if ($n + 1 -lt $names.Count) { $bestStart = $names[$n + 1] }   # don't try it again next time
    }
    if ($n + 1 -lt $names.Count) { Say "  Trying a lighter mode..." "Yellow"; Say "" }
}

Say ""
Say "The AI could not start in any mode." "Red"
Say "Most likely another program is using the graphics card (Unsloth Studio, a game, a video editor)." "Red"
Say "Close those and double-click Start AI again. Details are in: $LogDir" "Red"
Remove-Item $ModeFile -ErrorAction SilentlyContinue
Read-Host "Press Enter to close"
