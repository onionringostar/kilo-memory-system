# =====================================================================================
#  Install or Repair - puts the Memory System's settings into Kilo.
#  Run it once after downloading, and again if Kilo stops remembering, the helpers
#  disappear, after reinstalling Kilo, or if you moved this folder somewhere else.
#  Your memories (the "memory" folder) are never touched.
#  Kilo's old main settings file is kept next to it as kilo.jsonc.old.
# =====================================================================================
$ErrorActionPreference = "Stop"
$Root    = Split-Path -Parent $PSScriptRoot               # this Memory System folder
$RootFwd = $Root -replace '\\', '/'
$Src     = Join-Path $Root "system\kilo-config"
$KiloDir = Join-Path $env:USERPROFILE ".config\kilo"
$utf8    = New-Object Text.UTF8Encoding $false
function Say($t, $c = "Gray") { Write-Host $t -ForegroundColor $c }

try {
    New-Item -ItemType Directory -Force -Path (Join-Path $KiloDir "plugin") | Out-Null
    foreach ($d in @("memory\projects", "settings", "system\logs")) {
        New-Item -ItemType Directory -Force -Path (Join-Path $Root $d) | Out-Null
    }
    $about = Join-Path $Root "memory\about-me.md"
    if (-not (Test-Path $about)) { Copy-Item (Join-Path $Root "system\templates\about-me.md") $about }
    $keyFile = Join-Path $Root "settings\unsloth-api-key.txt"
    if (-not (Test-Path $keyFile)) { [IO.File]::WriteAllText($keyFile, "not-set-yet", $utf8) }

    # Kilo's main settings file (the old one is kept as kilo.jsonc.old)
    $dest = Join-Path $KiloDir "kilo.jsonc"
    if (Test-Path $dest) { Copy-Item $dest "$dest.old" -Force }
    $cfg = [IO.File]::ReadAllText((Join-Path $Src "kilo.jsonc"))
    [IO.File]::WriteAllText($dest, $cfg.Replace("F:/Projects/Memory System", $RootFwd), $utf8)

    # The memory plugin
    $plug = [IO.File]::ReadAllText((Join-Path $Src "plugin\memory-system.js"))
    [IO.File]::WriteAllText((Join-Path $KiloDir "plugin\memory-system.js"), $plug.Replace("F:/Projects/Memory System", $RootFwd), $utf8)

    # Unsloth settings point at the key file - fix the path if the folder moved
    $uj = Join-Path $KiloDir "kilo.json"
    if (Test-Path $uj) {
        $t = [IO.File]::ReadAllText($uj)
        $t = [regex]::Replace($t, '\{file:[^}]*unsloth-api-key\.txt\}', ('{file:' + $RootFwd + '/settings/unsloth-api-key.txt}'))
        [IO.File]::WriteAllText($uj, $t, $utf8)
    }

    Say ""
    Say "  Done. Close Kilo completely and open it again." "Green"
    Say "  Memory folder: $Root\memory" "Green"
    Say "  Tip: open memory\about-me.md in Notepad and tell the AI about yourself." "Green"
    Say "  Next: 'Start AI.bat' (local Qwen) or 'Use Unsloth Model.bat' (Unsloth Studio models)." "Green"
    Say "  Optional: 'Set Up GitHub Backup.bat' keeps a private online backup of your memory and projects." "Green"
} catch {
    Say "Repair failed: $($_.Exception.Message)" "Red"
}
Say ""
Read-Host "Press Enter to close"
