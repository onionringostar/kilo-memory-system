# =====================================================================================
#  Shared helpers for the launchers: reads settings\models.json and writes Kilo's model
#  settings (kilo.json, next to kilo.jsonc). Used by start-ai.ps1 and repair.ps1.
# =====================================================================================
$script:Root    = Split-Path -Parent $PSScriptRoot
$script:Utf8    = New-Object Text.UTF8Encoding $false
$script:KiloDir = Join-Path $env:USERPROFILE ".config\kilo"

function Get-ModelSettings {
    $file = Join-Path $script:Root "settings\models.json"
    if (-not (Test-Path $file)) {
        New-Item -ItemType Directory -Force -Path (Split-Path $file) | Out-Null
        Copy-Item (Join-Path $script:Root "system\templates\models.json") $file
    }
    $raw = [IO.File]::ReadAllText($file)
    try { return ($raw | ConvertFrom-Json) } catch { throw "settings\models.json has a typing mistake: $($_.Exception.Message)" }
}

function Find-Unsloth($cfg) {
    $try = @()
    if ($cfg.server.unsloth) { $try += $cfg.server.unsloth }
    $cmd = Get-Command unsloth -ErrorAction SilentlyContinue
    if ($cmd) { $try += $cmd.Source }
    $try += (Join-Path $env:USERPROFILE ".unsloth\studio\bin\unsloth.exe")
    foreach ($p in $try) { if ($p -and (Test-Path $p)) { return $p } }
    return $null
}

# Writes kilo.json: the Unsloth server, every model from models.json, which model is active,
# and which agent opens by default (coordinator for "team" models, solo for "simple" ones).
function Write-KiloModels($cfg, [string]$activeName, [int]$activeContext, [string]$serverModelId) {
    $port = if ($cfg.server.port) { [int]$cfg.server.port } else { 8888 }
    $keyFile = (Join-Path $script:Root "settings\unsloth-api-key.txt") -replace '\\', '/'
    $models = [ordered]@{}
    foreach ($p in $cfg.models.PSObject.Properties) {
        $m = $p.Value
        $id = $m.repo
        if ($p.Name -eq $activeName -and $serverModelId) { $id = $serverModelId }
        $ctx = [int]$m.context
        if ($p.Name -eq $activeName -and $activeContext -gt 0) { $ctx = $activeContext }
        if ($ctx -lt 8192) { $ctx = 32768 }
        $inputs = @("text"); if ($m.vision) { $inputs += "image" }
        $models[$id] = [ordered]@{
            name = "$($m.label) (Unsloth)"; tool_call = $true; reasoning = $true; attachment = [bool]$m.vision
            modalities = [ordered]@{ input = $inputs; output = @("text") }
            limit = [ordered]@{ context = $ctx; output = [Math]::Min(16384, [int]($ctx / 4)) }
        }
    }
    $active = $cfg.models.$activeName
    $activeId = if ($serverModelId) { $serverModelId } else { $active.repo }
    $agent = if ($active.mode -eq "simple") { "solo" } else { "coordinator" }
    $rootFwd = $script:Root -replace '\\', '/'
    # Kilo Desktop always starts new chats with its built-in "code" agent, so "code" is made to behave
    # as the coordinator (team models) or as solo (simple models). The named agents stay available too.
    if ($agent -eq "coordinator") {
        $codeAgent = [ordered]@{
            description = "Your main assistant: plans the work, hands it to helpers, checks it and reports back."
            prompt = "{file:$rootFwd/system/agents/coordinator.md}"
            steps = 60
            permission = [ordered]@{
                edit = "deny"; notebook_edit = "deny"
                bash = [ordered]@{ "*" = "deny"; "git status*" = "allow"; "git log*" = "allow"; "git diff*" = "allow"; "dir*" = "allow"; "ls*" = "allow"; "Get-ChildItem*" = "allow"; "type *" = "allow"; "Get-Content*" = "allow"; "Sort-Object*" = "allow"; "Select-Object*" = "allow"; "Where-Object*" = "allow"; "Format-Table*" = "allow"; "Format-List*" = "allow"; "Measure-Object*" = "allow"; "findstr*" = "allow"; "Select-String*" = "allow"; "Get-FileHash*" = "allow"; "Test-Path*" = "allow"; "git show*" = "allow"; "node --check*" = "allow"; "python -m py_compile*" = "allow"; "py -m py_compile*" = "allow" }
                task = [ordered]@{ "*" = "deny"; researcher = "allow"; builder = "allow"; checker = "allow" }
            }
        }
    } else {
        $codeAgent = [ordered]@{
            description = "Simple mode: does the work itself, no helpers."
            prompt = "{file:$rootFwd/system/agents/solo.md}"
            steps = 60
            permission = [ordered]@{ task = "deny" }
        }
    }
    $config = [ordered]@{
        '$schema' = "https://app.kilo.ai/config.json"
        model = "unsloth/$activeId"
        small_model = "unsloth/$activeId"
        default_agent = $agent
        agent = [ordered]@{ code = $codeAgent }
        provider = [ordered]@{
            unsloth = [ordered]@{
                name = "Unsloth"; npm = "@ai-sdk/openai-compatible"
                options = [ordered]@{ baseURL = "http://127.0.0.1:$port/v1"; apiKey = "{file:$keyFile}"; timeout = 900000 }
                models = $models
            }
        }
    }
    New-Item -ItemType Directory -Force -Path $script:KiloDir | Out-Null
    $target = Join-Path $script:KiloDir "kilo.json"
    if (Test-Path $target) { Copy-Item $target "$target.old" -Force }
    [IO.File]::WriteAllText($target, ($config | ConvertTo-Json -Depth 10), $script:Utf8)
    $ctxNow = $models[$activeId].limit.context
    [IO.File]::WriteAllText((Join-Path $script:Root "settings\model-context.txt"), "$ctxNow", $script:Utf8)
    return $agent
}
