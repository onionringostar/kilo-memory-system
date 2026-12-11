# =====================================================================================
#  Install or Repair - puts the Memory System's settings into Kilo.
#  Run it once after downloading, and again if Kilo stops remembering, the coordinator
#  disappears, after reinstalling Kilo, or if you moved this folder somewhere else.
#  Your memories (the "memory" folder) and your settings are never touched.
#  Kilo's previous settings are kept in %USERPROFILE%\.config\kilo\backups\ (dated).
# =====================================================================================
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "models.ps1")
$RootFwd = $Root -replace '\\', '/'
$Src     = Join-Path $Root "system\kilo-config"
function Say($t, $c = "Gray") { Write-Host $t -ForegroundColor $c }

try {
    New-Item -ItemType Directory -Force -Path (Join-Path $KiloDir "plugin") | Out-Null
    foreach ($d in @("memory\projects", "settings", "system\logs")) {
        New-Item -ItemType Directory -Force -Path (Join-Path $Root $d) | Out-Null
    }
    $about = Join-Path $Root "memory\about-me.md"
    if (-not (Test-Path $about)) { Copy-Item (Join-Path $Root "system\templates\about-me.md") $about }
    $keyFile = Join-Path $Root "settings\unsloth-api-key.txt"
    if (-not (Test-Path $keyFile)) { [IO.File]::WriteAllText($keyFile, "not-set-yet", $Utf8) }
    $cfg = Get-ModelSettings            # creates settings\models.json the first time

    # Keep a dated copy of Kilo's current settings before changing anything
    $bak = Join-Path $KiloDir ("backups\" + (Get-Date -Format "yyyy-MM-dd_HH-mm-ss"))
    New-Item -ItemType Directory -Force -Path $bak | Out-Null
    foreach ($f in @("kilo.jsonc", "kilo.json", "plugin\memory-system.js")) {
        $p = Join-Path $KiloDir $f
        if (Test-Path $p) { Copy-Item $p (Join-Path $bak ($f -replace '\\', '_')) }
    }

    # Kilo's main settings, with this folder's real location filled in
    $cfgText = [IO.File]::ReadAllText((Join-Path $Src "kilo.jsonc"))
    [IO.File]::WriteAllText((Join-Path $KiloDir "kilo.jsonc"), $cfgText.Replace("F:/Projects/Memory System", $RootFwd), $Utf8)

    # The memory plugin
    $plug = [IO.File]::ReadAllText((Join-Path $Src "plugin\memory-system.js"))
    [IO.File]::WriteAllText((Join-Path $KiloDir "plugin\memory-system.js"), $plug.Replace("F:/Projects/Memory System", $RootFwd), $Utf8)

    # The plugin's tools need Kilo's plugin package (Kilo installs it automatically from package.json)
    $pkg = Join-Path $KiloDir "package.json"
    $pj = if (Test-Path $pkg) { [IO.File]::ReadAllText($pkg) | ConvertFrom-Json } else { [pscustomobject]@{} }
    if (-not $pj.dependencies) { $pj | Add-Member -NotePropertyName dependencies -NotePropertyValue ([pscustomobject]@{}) -Force }
    if (-not $pj.dependencies.'@kilocode/plugin') {
        $pj.dependencies | Add-Member -NotePropertyName '@kilocode/plugin' -NotePropertyValue "latest" -Force
        [IO.File]::WriteAllText($pkg, ($pj | ConvertTo-Json -Depth 5), $Utf8)
    }

    # Model settings (kilo.json): every model from settings\models.json, main model selected
    $agent = Write-KiloModels $cfg $cfg.primary 0 ""

    # Old files from version 1 that are no longer used
    foreach ($old in @("Use Unsloth Model.bat", "system\use-unsloth.ps1", "system\rules\coordinator.md", "system\rules\helper.md")) {
        $p = Join-Path $Root $old
        if (Test-Path $p) { Remove-Item $p -Force }
    }

    Say ""
    Say "  Done. Close Kilo completely and open it again (or use 'Start AI.bat')." "Green"
    Say "  Memory folder: $Root\memory" "Green"
    Say "  Main model: $($cfg.models.($cfg.primary).label) - Kilo opens with the $agent." "Green"
    Say "  Your previous Kilo settings were saved in: $bak" "DarkGray"
} catch {
    Say "Repair failed: $($_.Exception.Message)" "Red"
}
Say ""
Read-Host "Press Enter to close"
