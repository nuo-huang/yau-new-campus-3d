# Headless Edge screenshot helper for visual QA.
# Usage: powershell -File scripts/shot.ps1 -Query "view=library&clean" -Out shots/library.png
param(
  [string]$Query = "clean",
  [string]$Out = "shots/out.png",
  [int]$Width = 1600,
  [int]$Height = 1000,
  [int]$Budget = 25000,
  [string]$BaseUrl = "http://127.0.0.1:5173/"
)
$edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$outPath = [System.IO.Path]::GetFullPath((Join-Path (Get-Location) $Out))
New-Item -ItemType Directory -Force -Path ([System.IO.Path]::GetDirectoryName($outPath)) | Out-Null
$profile = Join-Path $env:TEMP ("yau-shot-" + [guid]::NewGuid().ToString("N").Substring(0,8))
$url = "$BaseUrl`?$Query"
& $edge --headless=new --no-first-run --disable-extensions --user-data-dir="$profile" `
  --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist `
  --hide-scrollbars --window-size="$Width,$Height" --virtual-time-budget=$Budget `
  --screenshot="$outPath" "$url" 2>$null | Out-Null
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $profile
if (Test-Path $outPath) { "saved $outPath" } else { "FAILED $outPath" }
