$ErrorActionPreference = 'Stop'
$env:PATH = "C:\Program Files\Git\cmd;$env:LOCALAPPDATA\Programs\nodejs;C:\Program Files\nodejs;$env:APPDATA\npm;$env:PATH"
$projects = Split-Path $PSScriptRoot
$root = Join-Path $projects 'Trenchworks-Production'
function Confirm-CommandResult([string]$stage) {
  if ($LASTEXITCODE -ne 0) { throw "$stage failed ($LASTEXITCODE). The active version is unchanged." }
}
try {
  Set-Location -LiteralPath $root
  $lock = [System.IO.File]::Open("$root\update.lock",'OpenOrCreate','ReadWrite','None')
  $source = "$root\Source"
  $current = (& git -C $source rev-parse HEAD).Trim()
  Confirm-CommandResult 'Read production revision'
  $dirty = & git -C $source status --porcelain
  Confirm-CommandResult 'Check workspace'
  if ($dirty) { throw 'Local production source changes found. Preserving them and the active build.' }
  Write-Host 'Checking main for a compatible update...'
  & git -C $source fetch origin main
  Confirm-CommandResult 'Fetch'
  $candidate = (& git -C $source rev-parse FETCH_HEAD).Trim()
  Confirm-CommandResult 'Check upstream commit'
  $active = "$root\active.txt"
  if (Test-Path -LiteralPath $active) {
    $previous = (Get-Content -LiteralPath $active -Raw).Trim()
    if ($previous -notmatch '^[a-f0-9]{40}-[a-f0-9]{8}$') { throw 'Unrecognized build pointer.' }
    $installed = $previous.Substring(0,40)
    & git -C $source merge-base --is-ancestor $installed $current
    if ($LASTEXITCODE -eq 1) { $current = $installed }
    elseif ($LASTEXITCODE -ne 0) { throw 'Cannot verify the installed revision.' }
  }
  & git -C $source merge-base --is-ancestor $current $candidate
  if ($LASTEXITCODE -eq 1) {
    Write-Host 'Main does not yet include the installed integration. Keeping the qualified local revision.' -ForegroundColor Yellow
    $candidate = $current
  } else { Confirm-CommandResult 'Check ancestry' }
  $id = $candidate + '-' + [guid]::NewGuid().ToString('N').Substring(0,8)
  $release = "$root\builds\$id"
  New-Item -ItemType Directory -Path $release | Out-Null
  & git -C $source archive --format=tar -o "$root\stage.tar" $candidate
  Confirm-CommandResult 'Stage source'
  & tar.exe -xf "$root\stage.tar" -C $release
  Confirm-CommandResult 'Extract build'
  Set-Location -LiteralPath $release
  if (Test-Path -LiteralPath src\assets) { throw 'Upstream now ships its own asset folder. Review the local collection before updating.' }
  Copy-Item -LiteralPath "$root\Library\assets" -Destination src -Recurse
  Copy-Item -LiteralPath "$root\Library\corrections" -Destination examples\siege-lines-corrections\generated -Recurse
  & uv venv .iron --python 3.12
  Confirm-CommandResult 'Python runtime'
  $py = '.\.iron\Scripts\python.exe'
  & uv pip install --python $py --only-binary :all: -r scripts\windows-requirements.txt
  Confirm-CommandResult 'Native dependencies'
  & pnpm.cmd install --frozen-lockfile
  Confirm-CommandResult 'Locked dependencies'
  & pnpm.cmd test
  Confirm-CommandResult 'Geometry tests'
  & pnpm.cmd build
  Confirm-CommandResult 'Production build'
  & $py -B scripts\test_colossus.py -v
  Confirm-CommandResult 'Bounded native jobs'
  $env:TRENCHWORKS_LIBRARY = "$root\Library"
  $env:TRENCHWORKS_SHELF = "$projects\Iron Foundry Library\Eva"
  & $py -B scripts\test_desktop.py
  Confirm-CommandResult 'Local library and application'
  Set-Content -LiteralPath 'dist\build.txt' -Encoding ascii -Value $id
  Set-Content -LiteralPath "$root\candidate.txt" -Encoding ascii -Value $id
  if (Test-Path -LiteralPath $active) {
    [IO.File]::Replace("$root\candidate.txt",$active,"$root\previous.txt")
  } else { [IO.File]::Move("$root\candidate.txt",$active) }
  Write-Host "Installed $id" -ForegroundColor Green
  Write-Host 'Save your work, close any earlier server window, then open Trenchworks.'
} catch {
  Write-Host $_ -ForegroundColor Red
  if (!$env:TRENCHWORKS_TEST) { Read-Host 'Press Enter to close' }
  exit 1
} finally {
  if ($lock) { $lock.Dispose() }
}
if (!$env:TRENCHWORKS_TEST) { Read-Host 'Press Enter to close' }
