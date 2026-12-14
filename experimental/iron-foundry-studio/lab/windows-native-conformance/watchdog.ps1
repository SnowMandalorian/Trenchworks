# Windows 10+ x64 / PowerShell 7. Builds only a fixed-image parent-loss conformance fixture.
# Does not consume files supplied by the caller. Do not upload the temporary run directory.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not $IsWindows -or -not [Environment]::Is64BitProcess) { throw 'Requires Win64 pwsh' }
$known = @('C:\mingw64\bin\g++.exe','C:\msys64\mingw64\bin\g++.exe','C:\msys64\ucrt64\bin\g++.exe')
$found = Get-Command g++.exe -CommandType Application -ErrorAction SilentlyContinue
if ($found) { $known += $found.Source }
$compiler = $null
foreach ($candidate in $known) {
    if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
    $target = & $candidate -dumpmachine
    if ($LASTEXITCODE -eq 0 -and $target -eq 'x86_64-w64-mingw32') { $compiler = $candidate; break }
}
if (!$compiler) { throw 'No x64 MinGW g++ compiler on runner. Do not silently substitute MSVC.' }
if ((Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'guard.cpp')).Hash -ne 'e43331c83c0ed9663e344dd0e0d9e34a4317c8d54e663916acfe38a1387552e7') { throw 'Unexpected tiny guard dependency' }
$run = Join-Path ([IO.Path]::GetTempPath()) ('ifs-owner-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $run
$source = Join-Path $PSScriptRoot 'watchdog.cpp'
$exe = Join-Path $run 'watchdog.exe'
$oldPath = $env:PATH
try {
    $env:PATH = (Split-Path $compiler) + ';' + $oldPath
    & $compiler --version
    & $compiler '-std=c++20' '-O3' '-Wall' '-Wextra' '-ffp-contract=off' '-static' '-Wl,--no-insert-timestamp' '-s' $source '-o' $exe
    if ($LASTEXITCODE -ne 0) { throw 'Win64 watchdog build failed' }
} finally { $env:PATH = $oldPath }
Write-Output ('Fixed synthetic parent watchdog SHA256 ' + (Get-FileHash -LiteralPath $exe).Hash)
foreach ($round in 1..3) {
    $lines = @(& $exe)
    $rc = $LASTEXITCODE
    Write-Output $lines
    if ($rc -ne 0 -or $lines.Count -ne 6 -or
        $lines[0] -ne 'BAD_PID REFUSED_BEFORE_SPAWN' -or $lines[1] -ne 'BAD_CREATION_TIME REFUSED_BEFORE_SPAWN' -or
        $lines[2] -notmatch '^HOST_LOST_SUSPENDED PASS \d+ ms$' -or
        $lines[3] -notmatch '^HOST_LOST_ACTIVE_TREE PASS \d+ ms$' -or
        $lines[4] -notmatch '^FRESH_RETRY PASS \d+ ms$' -or
        $lines[5] -ne 'PARENT_WATCHDOG_SYNTHETIC_ONLY_OK') {
        throw "Parent watchdog failed (round $round; exit $rc)"
    }
}
Write-Output 'SYNTHETIC_PARENT_LOSS_3X_CONFIRMED'
