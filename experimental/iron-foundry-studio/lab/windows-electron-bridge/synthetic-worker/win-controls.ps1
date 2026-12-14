# Windows 10+ x64 / PowerShell 7. Builds only a disposable synthetic conformance job.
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
if ((Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'indexed.cpp')).Hash -ne 'a45fa0568166ee0d80a0130de325731da343b9690ffb910540cba2cbe86ce72d') { throw 'Unexpected 003G checker (preserve LF line endings)' }
$run = Join-Path ([IO.Path]::GetTempPath()) ('ifs-synthetic-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $run
$oldPath = $env:PATH
try {
    $env:PATH = (Split-Path $compiler) + ';' + $oldPath
    & $compiler --version
    foreach ($base in 'indexed','contact','guard') {
        $source = Join-Path $PSScriptRoot ($base + '.cpp')
        $output = Join-Path $run ($base + '.exe')
        & $compiler '-std=c++20' '-O3' '-ffp-contract=off' '-static' '-Wl,--no-insert-timestamp' '-s' $source '-o' $output
        if ($LASTEXITCODE -ne 0) { throw ("Failed building " + $base) }
        Write-Output ($base + ' SHA256 ' + (Get-FileHash -LiteralPath $output).Hash)
    }
} finally { $env:PATH = $oldPath }
foreach ($script in 'solve.py','coverage.py','synthetic.py') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $script) -Destination $run
}
$zip = Join-Path $run 'python.zip'
$py = Join-Path $run 'py'
Invoke-WebRequest -Uri 'https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip' -OutFile $zip -TimeoutSec 90
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne '52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964') { throw 'Unexpected embedded Python archive' }
Expand-Archive -LiteralPath $zip -DestinationPath $py
foreach ($part in 'python.exe','python314.zip','python314._pth','LICENSE.txt','vcruntime140.dll','vcruntime140_1.dll') {
    if (!(Test-Path -LiteralPath (Join-Path $py $part) -PathType Leaf)) { throw "Incomplete runtime: $part" }
}
# The child gets no tokens, compiler paths or application data paths as arguments.
$exe = Join-Path $run 'guard.exe'
& $exe
$rc = $LASTEXITCODE
$report = Join-Path $run 'synthetic.json'
if ($rc -ne 0) {
    foreach ($name in 'guard-test.log','synthetic.json') {
        $log = Join-Path $run $name
        if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Tail 30 }
    }
    throw "Containment or synthetic test failed ($rc)"
}
$data = Get-Content -LiteralPath $report -Raw | ConvertFrom-Json
if (-not $data.synthetic -or -not $data.embedded_windows_job -or $data.runtime -ne '3.14.11' -or
    $data.count -ne 23 -or $data.observed.volume -ne 5453.0625 -or $data.observed.cavities -ne 1 -or
    $data.observed.faces -ne 60 -or $data.cases.dimple.legacy_hits -ne 7 -or -not $data.cases.dimple.new_rejected -or
    $data.cases.'identical retry SHA-256' -ne '5e15be9ff820f62663844c57740c2746d7e472b1b36acacc8b2cc5b9fa30aba4') {
    throw 'Unexpected synthetic result'
}
Get-Content -LiteralPath $report
Write-Output 'SYNTHETIC_CONFORMANCE_COMPLETE_ONLY'
