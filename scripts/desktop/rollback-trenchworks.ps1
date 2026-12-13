$ErrorActionPreference = 'Stop'
$root = Join-Path (Split-Path $PSScriptRoot) 'Trenchworks-Production'
$lock = [System.IO.File]::Open("$root\update.lock",'OpenOrCreate','ReadWrite','None')
try {
  if ((Test-Path -LiteralPath "$root\previous.txt") -and !$env:TRENCHWORKS_RESTORE_ORIGINAL) {
    $id = (Get-Content -LiteralPath "$root\previous.txt" -Raw).Trim()
    if ($id -notmatch '^[a-f0-9]{40}-[a-f0-9]{8}$' -or !(Test-Path -LiteralPath "$root\builds\$id\dist\build.txt")) { throw 'Previous build is unavailable.' }
    Copy-Item -LiteralPath "$root\previous.txt" -Destination "$root\rollback.txt"
    [IO.File]::Replace("$root\rollback.txt","$root\active.txt","$root\previous.txt")
    Write-Host "Restored $id"
  } else {
    foreach ($name in 'start-trenchworks.ps1','update-trenchworks.ps1') {
      Copy-Item -LiteralPath "$root\Original\$name" -Destination "$PSScriptRoot\$name" -Force
    }
    Write-Host 'Restored original desktop launch and update commands.'
  }
  Write-Host 'Save any open projects, close old server windows, then reopen Trenchworks.'
} finally { $lock.Dispose() }
if (!$env:TRENCHWORKS_TEST) { Read-Host 'Press Enter to close' }
