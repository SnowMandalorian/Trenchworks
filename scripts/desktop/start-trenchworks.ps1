$ErrorActionPreference = 'Stop'
try {
  $projects = Split-Path $PSScriptRoot
  $homeDir = Join-Path $projects 'Trenchworks-Production'
  $id = (Get-Content -LiteralPath "$homeDir\active.txt" -Raw).Trim()
  if ($id -notmatch '^[a-f0-9]{40}-[a-f0-9]{8}$') { throw 'Invalid installation. Run Update Trenchworks.' }
  $release = Join-Path $homeDir "builds\$id"
  $env:TRENCHWORKS_PORT = '4173'
  $env:TRENCHWORKS_LIBRARY = "$homeDir\Library"
  $env:TRENCHWORKS_SHELF = "$projects\Iron Foundry Library\Eva"
  $url = 'http://127.0.0.1:4173'
  $running = $null
  try { $running = (Invoke-WebRequest "$url/build.txt" -UseBasicParsing -TimeoutSec 2).Content.Trim() } catch {}
  if ($running -and $running -ne $id) {
    throw 'Close the older Trenchworks server window first. Save your project before restarting.'
  }
  if ($running) {
    if (!$env:TRENCHWORKS_TEST) { Start-Process "$url/src/field/linked/index.html" }
    exit 0
  }
  Set-Location -LiteralPath $release
  Write-Host "Trenchworks | $id"
  Write-Host 'Keep this server window open while designing. Save before closing.'
  $options = @()
  if ($env:TRENCHWORKS_TEST) { $options += '--quiet' }
  & '.\.iron\Scripts\python.exe' -B scripts\colossus.py @options
  if ($LASTEXITCODE) { throw 'Unable to start. Close any previous server or run Update Trenchworks.' }
} catch {
  Write-Host $_ -ForegroundColor Red
  if (!$env:TRENCHWORKS_TEST) { Read-Host 'Press Enter to close' }
  exit 1
}
