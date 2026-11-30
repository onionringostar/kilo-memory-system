# One-time setup for automatic, PRIVATE GitHub backup of your AI memory and of every new project.
$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
$mem = Join-Path $root "memory"
$settings = Join-Path $root "settings"
New-Item -ItemType Directory -Force -Path $mem, $settings | Out-Null

function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User") +
    ";C:\Program Files\Git\cmd;C:\Program Files\GitHub CLI"
}
function Have($n) { [bool](Get-Command $n -ErrorAction SilentlyContinue) }
function Stop-Here($msg) { Write-Host ""; Write-Host $msg -ForegroundColor Yellow; Read-Host "Press Enter to close"; exit 1 }

Write-Host ""
Write-Host "=== GitHub backup for the Memory System ===" -ForegroundColor Cyan
Write-Host "This will:"
Write-Host "  1. install Git and the GitHub tool if you don't have them"
Write-Host "  2. sign you in to GitHub (a browser page opens - you type a short code)"
Write-Host "  3. create a PRIVATE repository 'kilo-memory-backup' with your AI memory"
Write-Host "  4. from now on, back up memory and every NEW project to private repositories automatically"
Write-Host "Nothing is ever made public. Passwords and keys are never uploaded."
Write-Host ""
Read-Host "Press Enter to continue (or close this window to cancel)"

Refresh-Path
if (-not (Have git)) { Write-Host "Installing Git..."; winget install --id Git.Git -e --accept-package-agreements --accept-source-agreements; Refresh-Path }
if (-not (Have gh))  { Write-Host "Installing GitHub tool..."; winget install --id GitHub.cli -e --accept-package-agreements --accept-source-agreements; Refresh-Path }
if (-not (Have git)) { Stop-Here "Git could not be installed automatically. Install it from https://git-scm.com/download/win and run this again." }
if (-not (Have gh))  { Stop-Here "The GitHub tool could not be installed automatically. Install it from https://cli.github.com and run this again." }

gh auth status *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Host ""
  Write-Host "Sign in to GitHub: follow the instructions below (choose GitHub.com, HTTPS, and 'Login with a web browser')." -ForegroundColor Cyan
  gh auth login --hostname github.com --git-protocol https --web
}
gh auth status *> $null
if ($LASTEXITCODE -ne 0) { Stop-Here "GitHub sign-in did not finish. Run this again." }
gh auth setup-git
$owner = (gh api user --jq .login | Out-String).Trim()
if (-not $owner) { Stop-Here "Could not read your GitHub name. Run this again." }
Write-Host "Signed in as $owner" -ForegroundColor Green

Set-Content -Path (Join-Path $settings "github-backup.json") -Value '{"enabled": true}' -Encoding ASCII

# --- memory repository
Set-Location $mem
if (-not (Test-Path ".git")) { git init -b main | Out-Null }
if (-not (git config user.name))  { git config user.name "Kilo Memory System" }
if (-not (git config user.email)) { git config user.email "memory-system@users.noreply.github.com" }
$repo = "kilo-memory-backup"
if (-not (git remote)) {
  gh repo view "$owner/$repo" *> $null
  if ($LASTEXITCODE -ne 0) { gh repo create "$owner/$repo" --private --description "Private backup of my Kilo AI memory (Memory System)" }
  git remote add origin "https://github.com/$owner/$repo.git"
}
if (-not (Test-Path "README.md")) {
  @"
# My AI memory (private backup)

Automatic backup of the Memory System ``memory`` folder.

- ``about-me.md`` - what the AI knows about me
- ``projects/<name>/`` - memory, journal and hand-off notes per project

## Restore on a new PC
Install the Memory System, then in its folder run:

    gh repo clone $owner/$repo memory
"@ | Set-Content -Path "README.md" -Encoding UTF8
}
git add -A
git commit -m "First backup $(Get-Date -Format 'yyyy-MM-dd HH:mm')" *> $null
git push -u origin HEAD:main
if ($LASTEXITCODE -ne 0) {
  Write-Host "The first upload did not go through (the repository may already contain a different backup). Tell Claude what the message above says." -ForegroundColor Yellow
} else {
  Write-Host ""
  Write-Host "Done! Your memory is backed up (private): https://github.com/$owner/$repo" -ForegroundColor Green
}
Write-Host ""
Write-Host "From now on every NEW project you open in Kilo gets its own private repository, with a README and docs."
Write-Host "To back up an OLDER project too, create an empty file named .kilo-github inside its folder and reopen it in Kilo."
Write-Host "Restart Kilo once so it picks this up."
Read-Host "Press Enter to close"
