# =====================================================================================
#  Start AI - starts your AI model (in Unsloth, or Qwen 3.8 in NInfer) with the right settings,
#  connects Kilo to it, then opens Kilo Desktop. Run it by double-clicking "Start AI.bat".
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
$firstPort = $port            # Unsloth moves to the next free port when this one is taken, so a few after it are checked too
$base = "http://127.0.0.1:$port"
$keyRefused = $false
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
        $mode = if ($m.mode -eq "simple") { "simple mode" } else { "with helpers for big jobs" }
        if ((Get-Engine $m) -eq "ninfer") { $mode += ", NInfer" }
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
function Loaded-Model {       # the model loaded in the server at $base, or nothing
    try { $r = Api "/v1/models" }
    catch {
        if ($_.Exception.Response -and @(401, 403) -contains [int]$_.Exception.Response.StatusCode) { $script:keyRefused = $true }
        return $null
    }
    $all = @($r.data)
    $l = @($all | Where-Object { $_.loaded -eq $true })
    if ($l.Count -gt 0) { return $l[0] }
    # A server that doesn't say what is loaded: its only model is the one. (One that says "not loaded" is still empty.)
    if ($all.Count -eq 1 -and $null -eq $all[0].loaded) { return $all[0] }
    return $null
}
function Use-Port([int]$p) {  # from here on, talk to the server on this port (and point Kilo at it)
    $script:port = $p
    $script:base = "http://127.0.0.1:$p"
    if (-not $cfg.server) { $cfg | Add-Member -NotePropertyName server -NotePropertyValue ([pscustomobject]@{}) -Force }
    $cfg.server | Add-Member -NotePropertyName port -NotePropertyValue $p -Force
}
function Busy-Ports { return @([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | ForEach-Object { $_.Port }) }
# Looks for a loaded model on the usual port and the 20 after it. If there is one, that port is used from then on.
function Find-Loaded {
    $script:keyRefused = $false
    $was = $port
    $busy = Busy-Ports
    foreach ($p in $firstPort..($firstPort + 20)) {
        if ($busy -notcontains $p) { continue }
        Use-Port $p
        $f = Loaded-Model
        # On the other ports some different program may answer: only believe it if it is clearly a loaded model.
        if ($f -and ($p -eq $firstPort -or $f.loaded -eq $true -or (Same-Model $f.id))) { return $f }
    }
    Use-Port $was
    return $null
}
function Same-Model($id) { return $id -and ($id -eq $m.repo -or $id.EndsWith(($m.repo -split "/")[-1])) }
# ---- Kilo itself. It may have been updated, moved or reinstalled, so it is looked for in every place that can know.
$kiloExeName = "kilo-desktop.exe"
$kiloPathFile = Join-Path $Root "settings\kilo-path.txt"      # where it was last time it opened
function Kilo-InFolder($dir) {     # the program in this folder; else in its newest "app-1.2.3" folder
    if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { return }
    $p = Join-Path $dir $kiloExeName
    if (Test-Path -LiteralPath $p) { $p }
    Get-ChildItem -LiteralPath $dir -Directory -Filter "app-*" -ErrorAction SilentlyContinue |
        Sort-Object { try { [version](($_.Name -replace '^app-', '') -replace '[^0-9.].*$', '') } catch { [version]"0.0" } } -Descending |
        ForEach-Object { $q = Join-Path $_.FullName $kiloExeName; if (Test-Path -LiteralPath $q) { $q } }
}
function Kilo-Places {             # everywhere Kilo may be, best guess first
    Kilo-InFolder (Join-Path $env:LOCALAPPDATA "KiloDesktop")
    if (Test-Path -LiteralPath $kiloPathFile) { ([IO.File]::ReadAllText($kiloPathFile)).Trim() }
    # what Windows knows: shortcuts (Start menu, desktop, taskbar) and the list of installed programs
    try {
        $shell = New-Object -ComObject WScript.Shell
        $dirs = @([Environment]::GetFolderPath("Programs"), [Environment]::GetFolderPath("CommonPrograms"), [Environment]::GetFolderPath("Desktop"),
                  [Environment]::GetFolderPath("CommonDesktopDirectory"), (Join-Path $env:APPDATA "Microsoft\Internet Explorer\Quick Launch\User Pinned")) | Where-Object { $_ }
        Get-ChildItem -LiteralPath $dirs -Filter "*kilo*.lnk" -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
            $t = $shell.CreateShortcut($_.FullName).TargetPath
            if ($t -and (Split-Path $t -Leaf) -eq $kiloExeName) { $t }
            if ($t) { Kilo-InFolder (Split-Path $t) }
        }
    } catch {}
    try {
        foreach ($k in @("HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*", "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*")) {
            Get-ItemProperty $k -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like "*Kilo*" -and $_.InstallLocation } |
                ForEach-Object { Kilo-InFolder ([string]$_.InstallLocation).Trim('"') }
        }
        $link = [string](Get-Item "HKCU:\Software\Classes\kilo-desktop\shell\open\command" -ErrorAction SilentlyContinue).GetValue("")
        if ($link -match '^\s*"([^"]+\.exe)"') { $Matches[1]; Kilo-InFolder (Split-Path $Matches[1]) }
    } catch {}
}
function Kilo-Search {             # last resort: look through the drives (not the Windows folder)
    Say "  Kilo is not in its usual place. Looking through your drives, this can take a minute..." "DarkGray"
    foreach ($d in [IO.DriveInfo]::GetDrives()) {
        if ("$($d.DriveType)" -ne "Fixed" -or -not $d.IsReady) { continue }
        Get-ChildItem -LiteralPath $d.RootDirectory.FullName -Directory -Force -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -notin @("Windows", '$Recycle.Bin', "System Volume Information", "Recovery") } |
            ForEach-Object { Get-ChildItem -LiteralPath $_.FullName -Filter $kiloExeName -File -Recurse -Depth 6 -Force -ErrorAction SilentlyContinue } |
            Sort-Object LastWriteTime -Descending | ForEach-Object { $_.FullName }
    }
}
function Kilo-Window { return @(Get-Process | Where-Object { $_.ProcessName -like "*kilo*" -and $_.MainWindowHandle -ne 0 }).Count -gt 0 }
function Try-Kilo($exe) {          # starts it and checks that its window really appears
    if (-not $exe -or -not (Test-Path -LiteralPath $exe)) { return $false }
    Say "Opening Kilo ($exe)..." "Green"
    try { Start-Process -FilePath $exe -WorkingDirectory (Split-Path $exe) -ErrorAction Stop } catch { Say "  That didn't work: $($_.Exception.Message)" "Yellow"; return $false }
    for ($i = 0; $i -lt 45; $i++) {
        Start-Sleep 1
        if (Kilo-Window) { [IO.File]::WriteAllText($kiloPathFile, $exe, $Utf8); return $true }
        # started, but gone again within a few seconds: a leftover of an old version, try the next one
        if ($i -ge 8 -and -not (Get-Process | Where-Object { $_.ProcessName -like "*kilo*" })) { break }
    }
    Say "  Kilo's window did not appear." "Yellow"
    return $false
}
function Open-Kilo {
    if (Kilo-Window) { Say "Kilo is already open. Close it and open it again so it picks up the model." "Yellow"; return }
    $tried = @()
    foreach ($find in @({ Kilo-Places }, { Kilo-Search })) {
        foreach ($exe in @(& $find)) {
            if (-not $exe -or $tried -contains $exe) { continue }
            $tried += $exe
            if (Try-Kilo $exe) { return }
        }
    }
    Say ""
    Say "  Could not find Kilo by itself. Open Kilo the way you normally do, the model is ready for it." "Yellow"
    Say "  Or drag Kilo's program (or a shortcut to it) into this window and press Enter. It is remembered from then on." "Yellow"
    $p = "$(Read-Host '  Kilo (or just press Enter)')".Trim().Trim('"')
    if ($p -like "*.lnk") { try { $p = (New-Object -ComObject WScript.Shell).CreateShortcut($p).TargetPath } catch {} }
    if ($p) { [void](Try-Kilo $p) }
}
function Connect-Kilo($loadedId, [int]$ctx, $vision) {
    $agent = Write-KiloModels $cfg $Model $ctx $loadedId $vision
    Say ""
    Say "  Ready: $($m.label)" "Green"
    Say "  Memory size (context): $ctx tokens" "Green"
    if ($agent -eq "coordinator") { Say "  Just talk to Kilo: it does the work, and sends helpers when a job is big." "Green" }
    else { Say "  Kilo opens in simple mode (one assistant, no helpers) - best for this smaller model." "Green" }
    if ($ctx -lt 32768) { Say "  Warning: only $ctx tokens fit. Big jobs may struggle. Try a smaller 'context' in settings\models.json if it won't load bigger." "Yellow" }
}
function Server-Info {        # context size and picture support, as the running Unsloth server reports them
    $info = @{ ctx = [int]$m.context; vision = $null }
    try {
        $props = Api "/v1/props"
        $n = 0
        if ($props.default_generation_settings.n_ctx) { $n = [int]$props.default_generation_settings.n_ctx } elseif ($props.n_ctx) { $n = [int]$props.n_ctx }
        if ($n -ge 8192) { $info.ctx = $n }
        if ($props.modalities -and $null -ne $props.modalities.vision) { $info.vision = [bool]$props.modalities.vision }
    } catch {}
    return $info
}
# A quick test that the model really calls tools (Kilo can't read or change files without them).
# Many home-made or "uncensored" model versions have a chat template without tool support.
# The model is asked the way Kilo asks it: thinking left on, with its own sampling settings and enough room to finish thinking.
# (With thinking switched off a model that uses tools well in Kilo made up an answer instead, and got a false warning.)
function Test-ToolUse($url, $modelId, $headers, $m) {
    Say "  Checking that the model can use Kilo's tools..." "DarkGray"
    $budget = if ($m.thinking_budget) { [int]$m.thinking_budget } else { 4096 }
    $body = [ordered]@{
        model = $modelId; max_tokens = $budget + 1024
        messages = @(@{ role = "user"; content = "Use the get_time tool to get the time in Paris. Do not answer with text." })
        tools = @(@{ type = "function"; function = @{ name = "get_time"; description = "Get the current time in a city"
                     parameters = @{ type = "object"; properties = @{ city = @{ type = "string" } }; required = @("city") } } })
    }
    if ($m.sampling) { foreach ($sp in $m.sampling.PSObject.Properties) { if ($sp.Name -notlike "_*" -and -not $body.Contains($sp.Name)) { $body[$sp.Name] = $sp.Value } } }
    try {
        $cut = $false
        foreach ($try in 1, 2) {      # answers differ from one time to the next: one miss is no verdict
            $r = Invoke-RestMethod -Uri "$url/v1/chat/completions" -Method Post -Headers $headers -ContentType "application/json" `
                 -Body ([Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 10))) -TimeoutSec 300
            $tc = @($r.choices[0].message.tool_calls)
            if ($tc.Count -gt 0 -and $tc[0].function.name -eq "get_time") { Say "  Tools: OK" "Green"; return }
            if ($r.choices[0].finish_reason -eq "length") { $cut = $true; break }
        }
        if ($cut) { Say "  (The tool test is not clear: the model was still thinking when its room ran out. Kilo may work fine.)" "DarkGray"; return }
        Say "" ; Say "  WARNING: this model did not use Kilo's tools in a quick test." "Yellow"
        Say "  It can chat, but it will probably fail at reading or changing files, and jobs will stall." "Yellow"
        Say "  Models from 'unsloth/...' on Hugging Face usually work; home-made or 'uncensored' versions often don't." "Yellow"
    } catch { Say "  (Couldn't run the tool test: $($_.Exception.Message))" "DarkGray" }
}
function Test-Answers($p) {   # true if anything at all answers on that port
    try { Invoke-WebRequest -Uri "http://127.0.0.1:$p/v1/models" -UseBasicParsing -TimeoutSec 3 | Out-Null; return $true }
    catch { return [bool]($_.Exception.Response) }
}

# =====================================================================================
#  NInfer (Qwen 3.8): fastest mode first; if it doesn't fit on the graphics card the next one
#  is tried automatically, and the one that worked is remembered.
# =====================================================================================
function Start-NInfer {
    $nport = if ($m.port) { [int]$m.port } else { 8080 }
    $nbase = "http://127.0.0.1:$nport"
    $id = Get-ModelId $m
    $ctx = if ($m.context) { [int]$m.context } else { 65536 }
    $budget = if ($m.thinking_budget) { [int]$m.thinking_budget } else { 3072 }
    if (Test-Answers $nport) {
        Say "Qwen 3.8 (NInfer) is already running." "Green"
        Connect-Kilo $id $ctx ([bool]$m.vision); Open-Kilo
        Say ""; Say "You can close this window (the model keeps running in the other one)."; Start-Sleep 8; exit
    }
    if (Find-Loaded) {
        Stop-Here "A model is running in Unsloth right now, and only one fits on the graphics card.`nClose the Unsloth app (or the other 'AI engine' window), then run Start AI again."
    }
    $dir = Find-NInfer $m
    if (-not $dir) { Stop-Here "Can't find NInfer (the folder with ninfer-serve.exe). Put its folder under 'folder' for this model in settings\models.json." }
    $server = Join-Path $dir "ninfer-serve.exe"
    $file = if ($m.file) { [string]$m.file } else { "models\qwen3_8_27b.ninfer" }
    $modelFile = if ([IO.Path]::IsPathRooted($file)) { $file } else { Join-Path $dir $file }
    if (-not (Test-Path $modelFile)) { Stop-Here "Can't find the model file: $modelFile" }

    $common = @(
        "--host", "127.0.0.1", "--port", "$nport", "--model-id", $id,
        "--max-concurrency", "1", "--max-context", "$ctx", "--kv-capacity", "$ctx",
        "--kv-dtype", "rk4v4", "--gdn-state-fp16", "--prefill-cublas", "--prefill-chunk", "2048",
        "--max-pending-requests", "16", "--pending-timeout-ms", "600000",
        "--max-private-continuations", "8", "--max-shared-prefixes", "8",
        "--host-state-slots", "32", "--host-kv-mib", "8192", "--auto-prefix-grid",
        # Against overthinking: a hard cap on thinking, a nudge to answer when it is reached, and
        # "conclude" ends thinking that goes round in circles.
        "--default-thinking-budget", "$budget", "--reasoning-loop", "conclude",
        "--thinking-budget-message", "`"Thinking limit reached. Decide now and act.`"",   # quoted: Start-Process joins arguments with spaces
        "--default-reasoning-effort", "medium",
        "--log-stats-interval-ms", "2000"
    )
    if ($m.extra) { $common += @($m.extra) }
    $modes = [ordered]@{
        "fast"     = @{ label = "fast mode (DFlash2 speed-up)"; args = @("--spec", "dflash2", "--draft-tokens", "7", "--lm-head-draft") }
        "balanced" = @{ label = "balanced mode (MTP speed-up)"; args = @("--spec", "mtp", "--draft-tokens", "3", "--lm-head-draft") }
        "standard" = @{ label = "standard mode"; args = @() }
    }
    $vision = [bool]$m.vision
    if ($vision) { foreach ($k in @($modes.Keys)) { $modes[$k].args += @("--vision", "--vision-residency", "overlay") } }
    $modeFile = Join-Path $Root "settings\gpu-mode.txt"
    $names = @($modes.Keys)
    $start = 0
    if (Test-Path $modeFile) { $i = [array]::IndexOf($names, ([IO.File]::ReadAllText($modeFile)).Trim()); if ($i -ge 0) { $start = $i } }
    for ($n = $start; $n -lt $names.Count; $n++) {
        $mode = $names[$n]
        $out = Join-Path $logDir "ninfer-$mode.log"
        $err = Join-Path $logDir "ninfer-$mode-errors.log"
        Say "  Loading Qwen 3.8 in $($modes[$mode].label) - usually 20-60 seconds..." "White"
        $p = Start-Process -FilePath $server -ArgumentList (@("`"$modelFile`"") + $common + $modes[$mode].args) -WorkingDirectory $dir `
             -NoNewWindow -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
        $ready = $false; $t0 = Get-Date
        while (-not $p.HasExited -and ((Get-Date) - $t0).TotalMinutes -lt 10) {
            Start-Sleep 2
            try { Invoke-WebRequest -Uri "$nbase/v1/models" -UseBasicParsing -TimeoutSec 3 | Out-Null; $ready = $true; break } catch {}
        }
        if ($ready) {
            [IO.File]::WriteAllText($modeFile, $mode)
            Connect-Kilo $id $ctx $vision
            Test-ToolUse $nbase $id @{} $m
            Open-Kilo
            Say ""
            Say "  Keep this window open while you use the AI. Close it to stop the model and free the graphics card." "Cyan"
            Say "  Live speed (tokens per second) shows below while the AI works:" "Cyan"
            Say ""
            $pos = @{ $out = 0; $err = 0 }
            while (-not $p.HasExited) {
                foreach ($f in @($out, $err)) {
                    try {
                        $fs = [IO.File]::Open($f, 'Open', 'Read', 'ReadWrite')
                        if ($pos[$f] -eq 0) { $pos[$f] = $fs.Length }
                        if ($fs.Length -gt $pos[$f]) {
                            [void]$fs.Seek($pos[$f], 'Begin')
                            $chunk = (New-Object IO.StreamReader($fs)).ReadToEnd()
                            $pos[$f] = $fs.Length
                            $chunk.TrimEnd() -split "`r?`n" | ForEach-Object { if ($_.Trim()) { Write-Host $_ } }
                        }
                        $fs.Close()
                    } catch {}
                }
                Start-Sleep -Milliseconds 700
            }
            Stop-Here "The AI engine stopped. Details are in $logDir"
        }
        if (-not $p.HasExited) { try { Stop-Process -Id $p.Id -Force } catch {} }
        $text = (Get-Content $out -Raw -ErrorAction SilentlyContinue) + (Get-Content $err -Raw -ErrorAction SilentlyContinue)
        if ($text -match "runtime reservation requires|failed to pin|out of memory|cudaMalloc") { Say "  That mode doesn't fit on the graphics card right now." "Yellow" }
        else { Say "  That mode didn't start (details: $err)." "Yellow" }
        if ($n + 1 -lt $names.Count) { Say "  Trying a lighter mode..." "Yellow" }
    }
    Remove-Item $modeFile -ErrorAction SilentlyContinue
    Stop-Here "Qwen 3.8 could not start in any mode. Most likely another program is using the graphics card (Unsloth, a game). Close it and try again. Details: $logDir"
}
if ((Get-Engine $m) -eq "ninfer") { Start-NInfer; exit }
if (Test-Answers 8080) {
    Stop-Here "Qwen 3.8 (NInfer) is running in another window, and only one model fits on the graphics card.`nClose that window, then run Start AI again."
}

# ---- 2. Already running?
$loaded = Find-Loaded
if ($loaded -and (Same-Model $loaded.id)) {
    Say "The model is already running." "Green"
    $si = Server-Info; Connect-Kilo $loaded.id $si.ctx $si.vision; Open-Kilo
    Say ""; Say "You can close this window (the model keeps running in the other one)."; Start-Sleep 8; exit
}
if ($loaded) {
    Stop-Here ("Another model is running in Unsloth right now ($($loaded.id)). Only one fits on the graphics card.`n" +
               "Close the Unsloth app (or the other 'AI engine' window), then run Start AI again.")
}

# ---- 3. Start it
$unsloth = Find-Unsloth $cfg
if (-not $unsloth) { Stop-Here "Can't find Unsloth on this PC. Install Unsloth, or put the full path to unsloth.exe under server -> unsloth in settings\models.json." }
# Something else on the usual port (often a leftover server without a model)? Then use the next free one.
$busy = Busy-Ports
$free = @($firstPort..($firstPort + 20) | Where-Object { $busy -notcontains $_ })
if ($free.Count -gt 0 -and $free[0] -ne $firstPort) {
    Say "  Port $firstPort is in use by another program, so port $($free[0]) is used this time. Nothing for you to do." "DarkGray"
    Use-Port $free[0]
}
$runArgs = @("run", "--model", $m.repo)
if ($m.variant) { $runArgs += @("--gguf-variant", $m.variant) }
$runArgs += @("--context-length", "$([int]$m.context)", "--port", "$port", "--disable-tools", "--api-only")
if ($m.extra) { $runArgs += @($m.extra) }
# Screenshots are read on the graphics card when there is room (seconds instead of over a minute each).
if (Test-PicturesFitOnCard $m) { $runArgs += "--mmproj-offload" }
# Against overthinking: a hard cap on the model's thinking (tokens), unless "extra" already sets one.
if ($m.thinking_budget -and -not (@($m.extra) -contains "--reasoning-budget")) { $runArgs += @("--reasoning-budget", "$([int]$m.thinking_budget)") }
# When the cap is reached the model is stopped in the middle of a sentence and used to work the same thing out again in
# the next step. This sentence is added to its thinking first. (An environment setting, so a server that doesn't know it just ignores it.)
if ($m.thinking_budget) { $env:LLAMA_ARG_THINK_BUDGET_MESSAGE = "`n`nI have thought long enough. I will write down in one or two lines what I have decided, then take the next step now.`n" }
Say "  (first start can take a few minutes while the model loads)" "DarkGray"
$proc = Start-Process -FilePath $unsloth -ArgumentList $runArgs -NoNewWindow -PassThru
$deadline = (Get-Date).AddMinutes(45)      # a first start may download many GB
$loaded = $null
$nextNote = (Get-Date).AddMinutes(2)
$keyNote = $false
while ((Get-Date) -lt $deadline -and -not $proc.HasExited) {
    Start-Sleep 3
    $loaded = Find-Loaded      # not only the port asked for: Unsloth may have moved to another one
    if ($loaded) { break }
    if ($keyRefused -and -not $keyNote) {
        $keyNote = $true
        Say "  The AI server does not accept the saved key. When 'API Key' shows above, copy that key into" "Yellow"
        Say "  $keyFile and save it. This window then continues by itself." "Yellow"
    }
    if ((Get-Date) -ge $nextNote) { Say "  ...still loading (a first start downloads the model, which can take a while)" "DarkGray"; $nextNote = (Get-Date).AddMinutes(2) }
}
if (-not $loaded) {
    if ($proc.HasExited) { Stop-Here "Unsloth stopped while loading the model. Read the messages above. If it ran out of memory, lower 'context' for this model in settings\models.json (for example 32768) and try again." }
    Stop-Here "The model did not start within 45 minutes. Read the messages above."
}
$si = Server-Info
Connect-Kilo $loaded.id $si.ctx $si.vision
$hdr = @{}; $k = Get-Key; if ($k -and $k -ne "not-set-yet") { $hdr.Authorization = "Bearer $k" }
Test-ToolUse $base $loaded.id $hdr $m
Open-Kilo
Say ""
Say "  Keep this window open while you use the AI. Close it to stop the model and free the graphics card." "Cyan"
Say ""
$proc.WaitForExit()
