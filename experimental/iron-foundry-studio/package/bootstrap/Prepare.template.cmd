@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem Iron Foundry Studio 5f4e621, standalone preview; this never launches the app.
set "IFS_BUNDLE=%~dp0"
set "IFS_TARGET=%~dp0Iron Foundry Studio"
set "IFS_PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
set "IFS_CURL=%SystemRoot%\System32\curl.exe"
set "IFS_TAR=%SystemRoot%\System32\tar.exe"
set "IFS_STAGE="
set "IFS_ERROR=Requires Windows 10 or 11 on x64 with system curl, tar and PowerShell."
if /i not "%PROCESSOR_ARCHITECTURE%"=="AMD64" goto fail
if not exist "%IFS_PS%" goto fail
if not exist "%IFS_CURL%" goto fail
if not exist "%IFS_TAR%" goto fail

set "IFS_ERROR=Iron Foundry Studio already exists here. Nothing overwritten."
if exist "%IFS_TARGET%" goto fail
set "IFS_ERROR=Extract all bootstrap files together first. Re-download if their checksums differ."
if not exist "%IFS_BUNDLE%app-payload.zip" goto fail
if not exist "%IFS_BUNDLE%payload-files.json" goto fail
"%IFS_PS%" -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; foreach($f in @(@('app-payload.zip','@@OVERLAY_SHA@@'),@('payload-files.json','@@MANIFEST_SHA@@'))) { if ((Get-FileHash -LiteralPath (Join-Path $env:IFS_BUNDLE $f[0]) -Algorithm SHA256).Hash -cne $f[1].ToUpperInvariant()) { throw ('Unexpected bootstrap file bytes: ' + $f[0]) } }"
if errorlevel 1 goto fail

set "IFS_STAGE=%~dp0.ifs-stage-%RANDOM%%RANDOM%%RANDOM%"
set "IFS_ERROR=Could not create staging folder. Choose a new local folder with write access."
if exist "%IFS_STAGE%" goto fail
mkdir "%IFS_STAGE%"
if errorlevel 1 goto fail
set "IFS_PAYLOAD=%IFS_STAGE%\engine"
mkdir "%IFS_PAYLOAD%"
if errorlevel 1 goto fail

echo Fetching the official Electron Windows x64 runtime from GitHub ^(151 MiB^)...
set "IFS_ERROR=Couldn't download Electron. Check your network and free disk space, then retry."
"%IFS_CURL%" --disable --proto =https --proto-redir =https --location --fail --connect-timeout 20 --max-time 600 --max-filesize 158514720 --output "%IFS_STAGE%\runtime.zip" "https://github.com/electron/electron/releases/download/v@@RUNTIME_V@@/electron-v@@RUNTIME_V@@-win32-x64.zip"
if errorlevel 1 goto fail
set "IFS_ERROR=Electron download did not match the pinned SHA-256. No files were run."
"%IFS_PS%" -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $h = Get-FileHash -LiteralPath (Join-Path $env:IFS_STAGE 'runtime.zip') -Algorithm SHA256; if ($h.Hash -cne '@@RUNTIME_SHA@@'.ToUpperInvariant()) { throw 'Electron checksum mismatch' }"
if errorlevel 1 goto fail

echo Extracting and verifying 87 files...
set "IFS_ERROR=Extraction failed. Check that the destination is a new local NTFS folder and has 600 MiB free."
"%IFS_TAR%" -xf "%IFS_STAGE%\runtime.zip" -C "%IFS_PAYLOAD%"
if errorlevel 1 goto fail
del /q "%IFS_PAYLOAD%\resources\default_app.asar"
if exist "%IFS_PAYLOAD%\resources\default_app.asar" goto fail
ren "%IFS_PAYLOAD%\electron.exe" "Iron Foundry Studio.exe"
if errorlevel 1 goto fail
"%IFS_TAR%" -xf "%IFS_BUNDLE%app-payload.zip" -C "%IFS_PAYLOAD%"
if errorlevel 1 goto fail

rem The verified manifest is generated from the exact accepted 87-file payload.
rem Check the final paths, exact bytes, and Internet Zone marking before exposing
rem the folder. Directory.Move refuses to overwrite, even if the target now exists.
set "IFS_ERROR=Assembled payload did not pass verification or the new folder could not be created. No app was launched."
"%IFS_PS%" -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $base=[IO.Path]::GetFullPath($env:IFS_PAYLOAD); $items=Get-Content -LiteralPath (Join-Path $env:IFS_BUNDLE 'payload-files.json') -Raw | ConvertFrom-Json; $names=[IO.Directory]::GetFiles($base,'*','AllDirectories'); if ($names.Count -ne 87) { throw 'Unexpected payload file count' }; foreach($file in $names) { $at=$file.Substring($base.Length+1).Replace('\','/'); $ref=$items.PSObject.Properties[$at]; if ($null -eq $ref -or $ref.Name -cne $at) { throw ('Unexpected payload file name: ' + $at) }; if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -cne $ref.Value.ToUpperInvariant()) { throw ('Unexpected payload file bytes: ' + $at) } }; $exe=Join-Path $base 'Iron Foundry Studio.exe'; Set-Content -LiteralPath $exe -Stream Zone.Identifier -Value ('[ZoneTransfer]','ZoneId=3') -Encoding Ascii; [IO.Directory]::Move($base,$env:IFS_TARGET)"
if errorlevel 1 goto fail

del /q "%IFS_STAGE%\runtime.zip"
rd "%IFS_STAGE%"
echo.
echo Ready: "%IFS_TARGET%\Iron Foundry Studio.exe"
echo Keep all sibling files together. The app was not launched or installed.
pause
exit /b 0

:fail
echo.
echo NOT PREPARED: %IFS_ERROR%
if defined IFS_STAGE echo Staging files may remain at "%IFS_STAGE%".
pause
exit /b 1
