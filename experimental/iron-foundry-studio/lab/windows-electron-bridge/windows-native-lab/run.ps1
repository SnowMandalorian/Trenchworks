param(
    [Parameter(Mandatory=$true)][string]$GuardSource,
    [Parameter(Mandatory=$true)][string]$ElectronExe
)
# Disposable hosted qualification, not a production build/app installer.
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
if (-not $IsWindows -or -not [Environment]::Is64BitProcess) { throw 'Windows x64 only' }
$GuardSource=(Resolve-Path -LiteralPath $GuardSource).Path
$ElectronExe=(Resolve-Path -LiteralPath $ElectronExe).Path
$python=Join-Path $env:Python_ROOT_DIR 'python.exe'
if (!(Test-Path -LiteralPath $python -PathType Leaf)) { throw 'Missing setup-python executable' }
$root=Join-Path ([IO.Path]::GetTempPath()) ('ifs-win-bridge-ci-'+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $root
try {
    $stagedSources=Join-Path $root 'fixed-synthetic-source'
    $stagedWorkers=Join-Path $root 'fixed-synthetic-workers'
    & $python -I -B (Join-Path $PSScriptRoot 'prepare.py') $GuardSource $stagedSources
    if ($LASTEXITCODE -ne 0) { throw 'Pinned helper staging refused' }
    & (Join-Path $stagedSources 'win-controls.ps1') -StagePath $stagedWorkers
    $entry=Join-Path $PSScriptRoot 'launch.cjs'
    $stdout=Join-Path $root 'stdout.log'
    $stderr=Join-Path $root 'stderr.log'
    $launchArgs='"'+$entry+'" "--ifs-test-staged-guard='+$stagedWorkers+'"'
    $p=Start-Process -FilePath $ElectronExe -ArgumentList $launchArgs -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    if (!$p.WaitForExit(185000)) {
        $p.Kill()
        throw 'Timed out; no Windows transport qualification'
    }
    $p.Refresh()
    $all=Get-Content -LiteralPath $stdout
    if ($p.ExitCode -ne 0 -or $all -notcontains 'WINDOWS_ELECTRON_JOB_CONTROL_TO_NTFS_PASS') {
        if (Test-Path -LiteralPath $stderr) { Get-Content -LiteralPath $stderr -Tail 30 }
        throw ('Electron qualification failed: '+$p.ExitCode)
    }
    $json=@($all | Where-Object { $_.StartsWith('{"platform":') })
    if ($json.Count -ne 1) { throw 'Missing unique synthetic receipt' }
    $proof=$json[0] | ConvertFrom-Json
    if ($proof.platform -ne 'win32' -or $proof.arch -ne 'x64' -or $proof.electron -ne '45.7.0' -or
        $proof.controls -ne 23 -or !$proof.guardDescendantKillProbe -or !$proof.jobScratchRemoved -or
        $proof.result.printQualified -or $proof.result.kind -ne 'research-working-copy' -or
        $proof.downloadChunks -ne 0 -or $proof.rendererResultBytes -ne 0 -or
        $proof.result.faces -ne 60 -or $proof.outputBytes -ne 3084 -or
        $proof.ntfs.chooserTested -or $proof.ntfs.printQualified -or !$proof.ntfs.fixtureDestination -or
        !$proof.ntfs.openHandle -or !$proof.ntfs.noReplace -or !$proof.ntfs.verifiedLease -or !$proof.ntfs.guardContained -or
        $proof.ntfs.bytes -ne $proof.outputBytes -or $proof.ntfs.sha256 -ne $proof.result.sha256 -or
        $proof.result.sha256 -ne '5e15be9ff820f62663844c57740c2746d7e472b1b36acacc8b2cc5b9fa30aba4') {
        throw 'Wrong receipt'
    }
    Write-Output $json[0]
} finally {
    # Windows Chromium's locks are closed after exit; remove the portable
    # compiler/runtime stage, synthetic files, and temporary profile together.
    for ($i=0; $i -lt 8 -and (Test-Path -LiteralPath $root); $i++) {
        try { Remove-Item -LiteralPath $root -Recurse -Force }
        catch {
            if ($i -eq 7) { throw }
            Start-Sleep -Milliseconds 250
        }
    }
    if (Test-Path -LiteralPath $root) { throw 'Temporary test data remains' }
}
Write-Output 'WINDOWS_ELECTRON_JOB_CONTROL_TO_NTFS_PASS'
