# =====================================================================================
#  Use Unsloth Model - connects Kilo to whatever model you have loaded in Unsloth Studio
#  (for example Gemma 4). Run it by double-clicking "Use Unsloth Model.bat".
#  Your memory and helper team work the same with any model.
# =====================================================================================
$ErrorActionPreference = "Continue"
$Root    = Split-Path -Parent $PSScriptRoot
$KeyFile = Join-Path $Root "settings\unsloth-api-key.txt"
$Base    = "http://127.0.0.1:8888"
$KiloDir = Join-Path $env:USERPROFILE ".config\kilo"
$Target  = Join-Path $KiloDir "kilo.json"
function Say($t, $c = "Gray") { Write-Host $t -ForegroundColor $c }

Say ""
Say "  Connect Kilo to Unsloth Studio" "Cyan"
Say "  ------------------------------" "Cyan"
Say "  First: open Unsloth Studio and load the model you want (for example Gemma 4)."
Say "  Close the 'Start AI' window first if it is open - both won't fit on the graphics card together."
Say ""

# 1. The API key (asked once, then remembered)
$key = ""
if (Test-Path $KeyFile) { $key = (Get-Content $KeyFile -Raw).Trim() }
if (-not $key -or $key -eq "not-set-yet") {
    Say "Unsloth needs a key so Kilo is allowed to talk to it (you only do this once):" "White"
    Say "  1. In Unsloth Studio click your avatar (bottom left) -> Settings -> API."
    Say "  2. Create a key (or copy your existing one). It starts with sk-unsloth-"
    Say "  3. Paste it below (right-click pastes) and press Enter."
    $key = (Read-Host "Key").Trim()
    if (-not $key) { Say "No key entered - nothing changed." "Red"; Read-Host "Press Enter to close"; exit 1 }
    [IO.File]::WriteAllText($KeyFile, $key, (New-Object Text.UTF8Encoding $false))
}

# 2. Ask Unsloth which model is loaded
$headers = @{ Authorization = "Bearer $key" }
try {
    $resp = Invoke-RestMethod -Uri "$Base/v1/models" -Headers $headers -TimeoutSec 10
} catch {
    $code = $null; if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
    if ($code -eq 401 -or $code -eq 403) {
        Say "Unsloth refused the key. Run this again and paste a fresh key." "Red"
        [IO.File]::WriteAllText($KeyFile, "not-set-yet", (New-Object Text.UTF8Encoding $false))
    } else {
        Say "Can't reach Unsloth Studio at $Base. Is it open with a model loaded?" "Red"
    }
    Read-Host "Press Enter to close"; exit 1
}
$all = @($resp.data)
$loaded = @($all | Where-Object { $_.loaded -eq $true })
if ($loaded.Count -eq 0) { $loaded = $all }
if ($loaded.Count -eq 0) { Say "Unsloth has no model loaded. Load one in Unsloth Studio, then run this again." "Red"; Read-Host "Press Enter to close"; exit 1 }

# 3. Work out the context size = how much the model can REALLY hold right now.
#    (The model files advertise their maximum, e.g. 262144, but Unsloth usually loads them with much less.
#     If Kilo believes the big number it never squeezes the chat in time and you get "message too long".)
$ctx = 0; $ctxFrom = ""
$OverrideFile = Join-Path $Root "settings\unsloth-context.txt"
if (Test-Path $OverrideFile) {
    $o = 0; if ([int]::TryParse((Get-Content $OverrideFile -Raw).Trim(), [ref]$o) -and $o -ge 4096) { $ctx = $o; $ctxFrom = "settings\unsloth-context.txt" }
}
if ($ctx -le 0) {
    foreach ($u in @("$Base/props", "$Base/v1/props", "$Base/slots")) {
        try {
            $props = Invoke-RestMethod -Uri $u -Headers $headers -TimeoutSec 5
            $n = 0
            if ($props.default_generation_settings.n_ctx) { $n = [int]$props.default_generation_settings.n_ctx }
            elseif ($props.n_ctx) { $n = [int]$props.n_ctx }
            elseif (@($props).Count -gt 0 -and @($props)[0].n_ctx) { $n = [int]@($props)[0].n_ctx }
            if ($n -ge 4096) { $ctx = $n; $ctxFrom = "Unsloth (loaded size)"; break }
        } catch {}
    }
}
if ($ctx -le 0) {
    foreach ($m in $loaded) {
        foreach ($f in @("loaded_context_length", "n_ctx", "context_length", "max_context_length", "context_window")) {
            if ($m.$f -and [int]$m.$f -gt $ctx) { $ctx = [int]$m.$f }
        }
        if ($m.meta -and $m.meta.n_ctx -and [int]$m.meta.n_ctx -gt $ctx) { $ctx = [int]$m.meta.n_ctx }
    }
    $ctxFrom = "model file (maximum, may be more than is really loaded)"
    # Be careful: assume a modest window, so Kilo squeezes the chat early enough.
    if ($ctx -gt 49152) { $ctx = 49152; $ctxFrom = "safe default (Unsloth did not say how much is loaded)" }
}
if ($ctx -le 0) { $ctx = 32768; $ctxFrom = "safe default" }
$out = [Math]::Min(16384, [int]($ctx / 4))

# 4. Write the Unsloth part of Kilo's settings (kilo.json; your main settings in kilo.jsonc are untouched)
$models = [ordered]@{}
$seen = @{}
# Register EVERY model Unsloth knows about, so you can pick any of them in Kilo's menu.
# (Only one fits in graphics memory at a time: load the one you pick in Unsloth Studio first.)
$register = @($all)
if ($register.Count -eq 0) { $register = $loaded }
foreach ($m in $register) {
    $short = ($m.id -split "/")[-1]
    if ($seen.ContainsKey($short)) { continue }      # Unsloth lists the same model twice (with and without "unsloth/")
    $seen[$short] = $true
    $models[$m.id] = [ordered]@{
        name = "$($m.id) (Unsloth)"; tool_call = $true; reasoning = $true; attachment = $true
        modalities = [ordered]@{ input = @("text", "image"); output = @("text") }
        limit = [ordered]@{ context = $ctx; output = $out }
    }
}
$keyRef = "{file:" + ($KeyFile -replace '\\', '/') + "}"
$config = [ordered]@{
    '$schema' = "https://app.kilo.ai/config.json"
    provider = [ordered]@{
        unsloth = [ordered]@{
            name = "Unsloth Studio"; npm = "@ai-sdk/openai-compatible"
            options = [ordered]@{ baseURL = "$Base/v1"; apiKey = $keyRef }
            models = $models
        }
    }
}
New-Item -ItemType Directory -Force -Path $KiloDir | Out-Null
if (Test-Path $Target) { Copy-Item $Target "$Target.old" -Force }      # keep the previous version
[IO.File]::WriteAllText($Target, ($config | ConvertTo-Json -Depth 10), (New-Object Text.UTF8Encoding $false))
[IO.File]::WriteAllText((Join-Path $Root "settings\model-context.txt"), "$ctx", (New-Object Text.UTF8Encoding $false))

Say ""
Say "Done! Kilo can now use $($models.Count) Unsloth model(s):" "Green"
foreach ($id in $models.Keys) {
    $isLoaded = @($loaded | Where-Object { $_.id -eq $id }).Count -gt 0
    $tag = if ($isLoaded) { "loaded now" } else { "load it in Unsloth Studio first" }
    Say "   $id   ($tag)" "Green"
}
Say "   Window size used for all of them: $ctx tokens (from $ctxFrom)" "Green"
if ($ctx -lt 60000) { Say "   Tip: this model only holds about $ctx tokens at once. In Unsloth Studio, raise 'Context Length' in the model settings to 65536 if it loads, then run this again - big jobs (audits) work much better." "Yellow" }
Say "   If Kilo still says 'message too long', create a text file settings\unsloth-context.txt containing just the real number (for example 50944) and run this again." "DarkGray"
Say ""
Say "Next:" "White"
Say "  1. Close Kilo completely and open it again (so it sees the new model)."
Say "  2. In the chat box, click the model name and pick the one marked (Unsloth)."
Say "  3. To go back to Qwen later: close Unsloth Studio, double-click 'Start AI', and pick Qwen 3.8 27B (local)."
Say ""
Say "If the AI says it changed files but nothing actually changes, Unsloth's own built-in tools are" "Yellow"
Say "intercepting Kilo's. Start the model from Unsloth with tools turned off (the --disable-tools option)." "Yellow"
Read-Host "Press Enter to close"
