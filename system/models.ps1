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

# Where NInfer is installed (only needed for models with "engine": "ninfer").
function Find-NInfer($m) {
    $try = @()
    if ($m -and $m.folder) { $try += $m.folder }
    $saved = Join-Path $script:Root "settings\ninfer-path.txt"
    if (Test-Path $saved) { $try += ([IO.File]::ReadAllText($saved)).Trim() }
    foreach ($d in (Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue).Root) {
        $try += [IO.Path]::Combine($d, "Programs\NInfer"), [IO.Path]::Combine($d, "NInfer")
    }
    foreach ($p in $try) { if ($p -and [IO.File]::Exists([IO.Path]::Combine($p, "ninfer-serve.exe"))) { return $p } }
    return $null
}
function Get-Engine($m) { if ($m.engine) { return ([string]$m.engine).ToLower() } return "unsloth" }
function Get-ModelId($m) {
    if ((Get-Engine $m) -eq "ninfer") { if ($m.model_id) { return $m.model_id } return "qwen3.8-27b" }
    return $m.repo
}

# Pictures (screenshots): Unsloth guesses whether the model's picture reader fits on the graphics card, guesses too
# carefully, and then runs it on the processor. One screenshot can then take over a minute in which nothing seems to
# happen. The model server writes the real numbers in its log at every start, so the last start of this same model at this
# same context tells whether it fits. True only if at least 1 GB of the card stays free, so text never gets slower for it.
# No log yet (first start), or it doesn't fit: false, and Unsloth decides like before.
function Test-PicturesFitOnCard($m, [string]$logDir = (Join-Path $env:USERPROFILE ".unsloth\studio\logs\llama-server")) {
    try {
        if (-not $m.vision -or -not $m.repo) { return $false }
        if (@($m.extra) -match '^--(no-)?mmproj') { return $false }      # set by hand in models.json: leave it alone
        $folder = "models--" + ($m.repo -replace '/', '--') + "\"
        foreach ($f in @(Get-ChildItem $logDir -Filter "llama-*.log" -ErrorAction Stop | Sort-Object LastWriteTime -Descending)) {
            $head = (Get-Content $f.FullName -TotalCount 600 -ErrorAction SilentlyContinue) -join "`n"
            if (-not $head.Contains($folder)) { continue }
            if ($head -notmatch 'llama_context: n_ctx\s+= (\d+)' -or [int]$Matches[1] -ne [int]$m.context) { continue }
            if ($head -notmatch 'memory usage of mmproj is ([\d.]+) MiB') { continue }
            $need = [double]::Parse($Matches[1], [Globalization.CultureInfo]::InvariantCulture)
            if ($head -notmatch 'will leave (\d+) >= \d+ MiB of free device memory, no changes needed') { return $false }
            return (([int]$Matches[1] - $need) -ge 1024)
        }
    } catch {}
    return $false
}

# Writes kilo.json: the model servers (Unsloth, and NInfer if a model uses it), every model from
# models.json, which model is active, and which agent opens by default (coordinator for "team"
# models, solo for "simple" ones). $activeVision: what the running server says (overrides models.json).
function Write-KiloModels($cfg, [string]$activeName, [int]$activeContext, [string]$serverModelId, $activeVision = $null) {
    $port = if ($cfg.server.port) { [int]$cfg.server.port } else { 8888 }
    $keyFile = (Join-Path $script:Root "settings\unsloth-api-key.txt") -replace '\\', '/'
    $lists = @{ unsloth = [ordered]@{}; ninfer = [ordered]@{} }
    $ninferPort = 8080
    foreach ($p in $cfg.models.PSObject.Properties) {
        $m = $p.Value
        $engine = Get-Engine $m
        if (-not $lists.ContainsKey($engine)) { continue }
        $id = Get-ModelId $m
        if ($p.Name -eq $activeName -and $serverModelId) { $id = $serverModelId }
        if ($engine -eq "ninfer" -and $m.port) { if ($p.Name -eq $activeName -or $ninferPort -eq 8080) { $ninferPort = [int]$m.port } }
        $ctx = [int]$m.context
        if ($p.Name -eq $activeName -and $activeContext -gt 0) { $ctx = $activeContext }
        if ($ctx -lt 8192) { $ctx = 32768 }
        $vision = [bool]$m.vision
        if ($p.Name -eq $activeName -and $null -ne $activeVision) { $vision = [bool]$activeVision }
        $thinks = $true; if ($null -ne $m.thinking) { $thinks = [bool]$m.thinking }
        $inputs = @("text"); if ($vision) { $inputs += "image" }
        $tag = if ($engine -eq "ninfer") { "NInfer" } else { "Unsloth" }
        $lists[$engine][$id] = [ordered]@{
            name = "$($m.label) ($tag)"; tool_call = $true; reasoning = $thinks; attachment = $vision
            modalities = [ordered]@{ input = $inputs; output = @("text") }
            limit = [ordered]@{ context = $ctx; output = [Math]::Min(16384, [int]($ctx / 4)) }
        }
        # The model maker's recommended sampling settings (temperature, top_p, top_k, ...). Kilo sends
        # none of its own for these models, so without this the server's generic defaults are used.
        if ($m.sampling) {
            $opts = [ordered]@{}
            foreach ($sp in $m.sampling.PSObject.Properties) { if ($sp.Name -notlike "_*") { $opts[$sp.Name] = $sp.Value } }
            if ($opts.Count -gt 0) { $lists[$engine][$id].options = $opts }
        }
    }
    $active = $cfg.models.$activeName
    $activeEngine = Get-Engine $active
    $activeId = if ($serverModelId) { $serverModelId } else { Get-ModelId $active }
    $agent = if ($active.mode -eq "simple") { "solo" } else { "coordinator" }
    $rootFwd = $script:Root -replace '\\', '/'
    # Kilo Desktop always starts new chats with its built-in "code" agent, so "code" is made to behave
    # as the coordinator (team models) or as solo (simple models). The named agents stay available too.
    if ($agent -eq "coordinator") {
        $codeAgent = [ordered]@{
            description = "Your main assistant: does the work, leads helpers for big jobs, checks it and reports back."
            prompt = "{file:$rootFwd/system/agents/coordinator.md}`n{file:$rootFwd/system/agents/craft.md}"
            steps = 200
            permission = [ordered]@{
                # Never a plain edit "deny" here: Kilo copies it onto every helper, which took the builder's edit tool away.
                task = [ordered]@{ "*" = "deny"; researcher = "allow"; builder = "allow"; checker = "allow" }
            }
        }
    } else {
        $codeAgent = [ordered]@{
            description = "Simple mode: does the work itself, no helpers."
            prompt = "{file:$rootFwd/system/agents/solo.md}`n{file:$rootFwd/system/agents/craft.md}"
            steps = 200
            permission = [ordered]@{ task = "deny" }
        }
    }
    $config = [ordered]@{
        '$schema' = "https://app.kilo.ai/config.json"
        model = "$activeEngine/$activeId"
        small_model = "$activeEngine/$activeId"
        default_agent = $agent
        agent = [ordered]@{ code = $codeAgent }
        provider = [ordered]@{}
    }
    if ($lists.unsloth.Count -gt 0) {
        $config.provider.unsloth = [ordered]@{
            name = "Unsloth"; npm = "@ai-sdk/openai-compatible"
            options = [ordered]@{ baseURL = "http://127.0.0.1:$port/v1"; apiKey = "{file:$keyFile}"; timeout = 900000 }
            models = $lists.unsloth
        }
    }
    if ($lists.ninfer.Count -gt 0) {
        $config.provider.ninfer = [ordered]@{
            name = "NInfer"; npm = "@ai-sdk/openai-compatible"
            options = [ordered]@{ baseURL = "http://127.0.0.1:$ninferPort/v1"; apiKey = "none"; timeout = 900000 }
            models = $lists.ninfer
        }
    }
    New-Item -ItemType Directory -Force -Path $script:KiloDir | Out-Null
    $target = Join-Path $script:KiloDir "kilo.json"
    if (Test-Path $target) { Copy-Item $target "$target.old" -Force }
    [IO.File]::WriteAllText($target, ($config | ConvertTo-Json -Depth 10), $script:Utf8)
    $ctxNow = $lists[$activeEngine][$activeId].limit.context
    [IO.File]::WriteAllText((Join-Path $script:Root "settings\model-context.txt"), "$ctxNow", $script:Utf8)
    return $agent
}
