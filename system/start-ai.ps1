# =====================================================================================
#  Start AI - starts your AI model in Unsloth with the right settings, connects Kilo to it,
#  then opens Kilo Desktop. Run it by double-clicking "Start AI.bat".
#  Keep the window open while you use the AI (closing it stops the model).
#
#  Which models you have, and which one is the main one: settings\models.json
# =====================================================================================
param([string]$Model = "")
$ErrorActionPreference = "Continue"
. (Join-Path $PSScriptRoot "models.ps1")
$Host.UI.RawUI.WindowTitle = "AI engine - keep this window open"
function Say($t, $c = "Gray") { Write-Host $t -ForegroundColor $c }
function Stop-Here($msg) { Say ""; Say $msg "Red"; Read-Host "Press Enter to close"; exit 1 }

try { $cfg = Get-ModelSettings } catch { Stop-Here $_.Exception.Message }
$port = if ($cfg.server.port) { [int]$cfg.server.port } else { 8888 }
$base = "http://127.0.0.1:$port"
$keyFile = Join-Path $Root "settings\unsloth-api-key.txt"
$logDir = Join-Path $Root "system\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

# ---- 1. Pick the model
$names = @($cfg.models.PSObject.Properties.Name)
if (-not $Model) {
    Say ""
    Say "  Which AI model?" "Cyan"
    for ($i = 0; $i -lt $names.Count; $i++) {
        $m = $cfg.models.($names[$i])
        $tag = if ($names[$i] -eq $cfg.primary) { "  <- main model (just press Enter)" } else { "" }
        $mode = if ($m.mode -eq "simple") { "simple mode" } else { "coordinator + helpers" }
        Say ("   {0}. {1}  [{2}]{3}" -f ($i + 1), $m.label, $mode, $tag)
    }
    $pick = (Read-Host "Number").Trim()
    if ($pick -match '^\d+$' -and [int]$pick -ge 1 -and [int]$pick -le $names.Count) { $Model = $names[[int]$pick - 1] }
    else { $Model = $cfg.primary }
}
$m = $cfg.models.$Model
if (-not $m) { Stop-Here "There is no model called '$Model' in settings\models.json." }
Say ""
Say "  Starting $($m.label) ..." "Cyan"

function Get-Key { if (Test-Path $keyFile) { return ([IO.File]::ReadAllText($keyFile)).Trim() } return "" }
function Api($path) {
    $k = Get-Key
    $h = @{}; if ($k -and $k -ne "not-set-yet") { $h.Authorization = "Bearer $k" }
    return Invoke-RestMethod -Uri "$base$path" -Headers $h -TimeoutSec 5
}
function Loaded-Model {
    try { $r = Api "/v1/models" } catch { return $null }
    $all = @($r.data)
    $l = @($all | Where-Object { $_.loaded -eq $true })
    if ($l.Count -gt 0) { return $l[0] }
    if ($all.Count -eq 1) { return $all[0] }
    return $null
}
function Same-Model($id) { return $id -and ($id -eq $m.repo -or $id.EndsWith(($m.repo -split "/")[-1])) }
function Open-Kilo {
    if (Get-Process | Where-Object { $_.ProcessName -like "*kilo*" -and $_.MainWindowHandle -ne 0 }) {
        Say "Kilo is already open. Close it and open it again so it picks up the model." "Yellow"; return
    }
    $exe = Join-Path $env:LOCALAPPDATA "KiloDesktop\kilo-desktop.exe"
    if (-not (Test-Path $exe)) {
        $f = Get-ChildItem (Join-Path $env:LOCALAPPDATA "KiloDesktop") -Filter "kilo-desktop.exe" -Recurse -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($f) { $exe = $f.FullName } else { $exe = $null }
    }
    if ($exe) { Say "Opening Kilo..." "Green"; Start-Process $exe } else { Say "Now open Kilo Desktop from the Start menu." "Green" }
}
function Connect-Kilo($loaded) {
    $ctx = [int]$m.context
    try {
        $props = Api "/v1/props"
        $n = 0
        if ($props.default_generation_settings.n_ctx) { $n = [int]$props.default_generation_settings.n_ctx } elseif ($props.n_ctx) { $n = [int]$props.n_ctx }
        if ($n -ge 8192) { $ctx = $n }
    } catch {}
    $agent = Write-KiloModels $cfg $Model $ctx $loaded.id
    Say ""
    Say "  Ready: $($m.label)" "Green"
    Say "  Memory size (context): $ctx tokens" "Green"
    if ($agent -eq "coordinator") { Say "  Kilo opens with the Coordinator - just talk to it, it runs the helpers for you." "Green" }
    else { Say "  Kilo opens in simple mode (one assistant, no helpers) - best for this smaller model." "Green" }
    if ($ctx -lt 32768) { Say "  Warning: only $ctx tokens fit. Big jobs may struggle. Try a smaller 'context' in settings\models.json if it won't load bigger." "Yellow" }
}

# ---- 2. Already running?
$loaded = Loaded-Model
if ($loaded -and (Same-Model $loaded.id)) {
    Say "The model is already running." "Green"
    Connect-Kilo $loaded; Open-Kilo
    Say ""; Say "You can close this window (the model keeps running in the other one)."; Start-Sleep 8; exit
}
if ($loaded) {
    Stop-Here ("Another model is running in Unsloth right now ($($loaded.id)). Only one fits on the graphics card.`n" +
               "Close the Unsloth app (or the other 'AI engine' window), then run Start AI again.")
}

# ---- 3. Start it
$unsloth = Find-Unsloth $cfg
if (-not $unsloth) { Stop-Here "Can't find Unsloth on this PC. Install Unsloth, or put the full path to unsloth.exe under server -> unsloth in settings\models.json." }
$runArgs = @("run", "--model", $m.repo)
if ($m.variant) { $runArgs += @("--gguf-variant", $m.variant) }
$runArgs += @("--context-length", "$([int]$m.context)", "--port", "$port", "--disable-tools", "--api-only")
if ($m.extra) { $runArgs += @($m.extra) }
Say "  (first start can take a few minutes while the model loads)" "DarkGray"
$proc = Start-Process -FilePath $unsloth -ArgumentList $runArgs -NoNewWindow -PassThru
$deadline = (Get-Date).AddMinutes(45)      # a first start may download many GB
$loaded = $null
$nextNote = (Get-Date).AddMinutes(2)
while ((Get-Date) -lt $deadline -and -not $proc.HasExited) {
    Start-Sleep 3
    $loaded = Loaded-Model
    if ($loaded) { break }
    if ((Get-Date) -ge $nextNote) { Say "  ...still loading (a first start downloads the model, which can take a while)" "DarkGray"; $nextNote = (Get-Date).AddMinutes(2) }
}
if (-not $loaded) {
    if ($proc.HasExited) { Stop-Here "Unsloth stopped while loading the model. Read the messages above. If it ran out of memory, lower 'context' for this model in settings\models.json (for example 32768) and try again." }
    Stop-Here "The model did not start within 45 minutes. Read the messages above."
}
Connect-Kilo $loaded
Open-Kilo
Say ""
Say "  Keep this window open while you use the AI. Close it to stop the model and free the graphics card." "Cyan"
Say ""
$proc.WaitForExit()
