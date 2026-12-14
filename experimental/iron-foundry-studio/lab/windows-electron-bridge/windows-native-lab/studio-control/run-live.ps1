param(
    [Parameter(Mandatory=$true)][string]$GuardSource,
    [Parameter(Mandatory=$true)][string]$ElectronExe,
    [Parameter(Mandatory=$true)][string]$Dist
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
if (-not $IsWindows -or -not [Environment]::Is64BitProcess) { throw 'Windows x64 only' }
$GuardSource=(Resolve-Path -LiteralPath $GuardSource).Path
$ElectronExe=(Resolve-Path -LiteralPath $ElectronExe).Path
$Dist=(Resolve-Path -LiteralPath $Dist).Path
$python=Join-Path $env:Python_ROOT_DIR 'python.exe'
$root=Join-Path ([IO.Path]::GetTempPath()) ('ifs-win-live-'+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $root
try {
    $src=Join-Path $root 'fixed-source'
    $workers=Join-Path $root 'fixed-workers'
    & $python -I -B (Join-Path $PSScriptRoot '../prepare.py') $GuardSource $src
    if ($LASTEXITCODE -ne 0){throw 'Pinned helper staging refused'}
    & (Join-Path $src 'win-controls.ps1') -StagePath $workers
    foreach($mode in @('save','stale')){
        $dest=Join-Path $root ('app-'+$mode)
        & $python -I -B (Join-Path $PSScriptRoot 'prepare_studio.py') stage $dest $Dist
        if ($LASTEXITCODE -ne 0){throw 'Disposable Studio staging refused'}
        $entry=Join-Path $dest 'native-test/exercise.cjs'
        $target=Join-Path $dest 'main.cjs'
        $out=Join-Path $root ($mode+'.out')
        $err=Join-Path $root ($mode+'.err')
        $args='--use-angle=swiftshader --enable-unsafe-swiftshader "'+$entry+'" "'+$target+'" "'+$workers+'" '+$mode
        $proc=Start-Process -FilePath $ElectronExe -ArgumentList $args -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
        if (!$proc.WaitForExit(85000)){ $proc.Kill(); throw 'Private Studio control timed out'}
        $proc.Refresh()
        $lines=Get-Content -LiteralPath $out
        if ($proc.ExitCode -ne 0 -or $lines -notcontains ('IFS_WIN_LIVE_STUDIO_PASS '+$mode)) {
            if (Test-Path -LiteralPath $err) {Get-Content -LiteralPath $err -Tail 35}
            throw ('Studio fixture refused in '+$mode+': '+$proc.ExitCode)
        }
        $json=@($lines|Where-Object{$_.StartsWith('{"scope":')})
        if ($json.Count -ne 1){throw 'Expected one exact Studio receipt per mode'}
        $p=$json[0]|ConvertFrom-Json
        if ($p.scope -ne 'actual-studio-win64-synthetic-only' -or $p.mode -ne $mode -or
            $p.platform -ne 'win32' -or $p.electron -ne '45.7.0' -or $p.inputs -ne 2 -or
            $p.faces -ne 60 -or $p.joinedBytes -ne 3084 -or $p.rendererResultBytes -ne 0 -or
            $p.sha256 -ne '5e15be9ff820f62663844c57740c2746d7e472b1b36acacc8b2cc5b9fa30aba4' -or
            !$p.injectedChooser -or $p.realChooserTested -or !$p.oneUse -or !$p.knownPlacementOnly -or
            !$p.scratchRemoved -or $p.printQualified -or $p.controls -ne 23 -or
            !$p.guardPeakCommitBytes -or
            ($mode -eq 'save' -and (!$p.ntfs.verifiedLease -or !$p.ntfs.noReplace -or $p.staleRejected)) -or
            ($mode -eq 'stale' -and (!$p.staleRejected -or $null -ne $p.ntfs))) {
            throw ('Wrong Studio proof for '+$mode)
        }
        Write-Output $json[0]
    }
} finally {
    for ($i=0; $i -lt 8 -and (Test-Path -LiteralPath $root); $i++){
        try{ Remove-Item -LiteralPath $root -Recurse -Force }
        catch { if($i -eq 7){throw}; Start-Sleep -Milliseconds 250 }
    }
    if(Test-Path -LiteralPath $root){throw 'Temporary test data remains'}
}
Write-Output 'IFS_WIN_LIVE_STUDIO_WINDOWS_X64_PASS'
