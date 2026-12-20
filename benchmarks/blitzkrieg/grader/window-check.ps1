# Starts a built game, watches it for a few minutes and takes window screenshots.
# Prints one JSON line. Used only by the Blitzkrieg grader; never copied into a run folder.
param(
  [Parameter(Mandatory = $true)][string]$Start,     # path to dist\start.bat
  [Parameter(Mandatory = $true)][string]$Root,      # folder whose processes belong to the game (the copy)
  [Parameter(Mandatory = $true)][string]$OutDir,    # where screenshots go
  [int[]]$At = @(10, 60, 180)
)
$ErrorActionPreference = "SilentlyContinue"
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public class W {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsHungAppWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
}
"@
$rootFull = [IO.Path]::GetFullPath($Root).TrimEnd('\') + '\'
$t0 = Get-Date
$p = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", "`"$Start`"" -WorkingDirectory (Split-Path $Start) -PassThru -WindowStyle Minimized

function GameProcs {
  Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($rootFull, [StringComparison]::OrdinalIgnoreCase) -and $_.StartTime -ge $t0.AddSeconds(-2) }
}
function Shot($proc, $file) {
  $h = $proc.MainWindowHandle
  if ($h -eq [IntPtr]::Zero) { return $null }
  [W]::SetForegroundWindow($h) | Out-Null
  Start-Sleep -Milliseconds 400
  $r = New-Object W+R
  [W]::GetWindowRect($h, [ref]$r) | Out-Null
  $w = $r.Rt - $r.L; $hh = $r.B - $r.T
  if ($w -le 0 -or $hh -le 0) { return $null }
  $bmp = New-Object Drawing.Bitmap $w, $hh
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($r.L, $r.T, 0, 0, $bmp.Size)
  $bmp.Save($file, [Drawing.Imaging.ImageFormat]::Png)
  # how much of the picture is not black, and how many different colours (sampled)
  $lit = 0; $n = 0; $colors = @{}
  for ($x = 0; $x -lt $w; $x += [Math]::Max(1, [int]($w / 60))) {
    for ($y = 0; $y -lt $hh; $y += [Math]::Max(1, [int]($hh / 60))) {
      $c = $bmp.GetPixel($x, $y); $n++
      if (($c.R + $c.G + $c.B) -gt 40) { $lit++ }
      $colors[[int]($c.R / 16) * 256 + [int]($c.G / 16) * 16 + [int]($c.B / 16)] = 1
    }
  }
  $g.Dispose(); $bmp.Dispose()
  return @{ file = $file; width = $w; height = $hh; litShare = [Math]::Round($lit / [Math]::Max(1, $n), 3); colors = $colors.Count; hung = [W]::IsHungAppWindow($h) }
}

$res = @{ launched = $true; seen = $false; window = $false; shots = @(); alive = @{}; names = @() }
foreach ($t in $At) {
  while (((Get-Date) - $t0).TotalSeconds -lt $t) { Start-Sleep -Milliseconds 500; if (GameProcs) { $res.seen = $true } }
  $procs = @(GameProcs)
  $res.alive["$t"] = ($procs.Count -gt 0)
  foreach ($q in $procs) { if ($res.names -notcontains $q.ProcessName) { $res.names += $q.ProcessName } }
  $win = $procs | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
  if ($win) {
    $res.window = $true
    $s = Shot $win (Join-Path $OutDir ("screen-{0}s.png" -f $t))
    if ($s) { $s.at = $t; $res.shots += $s }
  }
}
# stop everything the game started
GameProcs | Stop-Process -Force
if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
$res | ConvertTo-Json -Depth 5 -Compress
