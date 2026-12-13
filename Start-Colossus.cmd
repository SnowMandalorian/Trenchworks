@echo off
setlocal
cd /d "%~dp0"
if /i "%~1"=="setup" goto setup
if exist ".iron\Scripts\python.exe" if exist "dist\src\field\linked\index.html" goto launch
:setup
where uv >nul 2>&1 || goto fail
where pnpm >nul 2>&1 || goto fail
if not exist ".iron\Scripts\python.exe" (
  uv venv .iron --python 3.12 || goto fail
)
uv pip install --python .iron\Scripts\python.exe --only-binary :all: -r scripts\windows-requirements.txt || goto fail
call pnpm install --frozen-lockfile || goto fail
call pnpm build || goto fail
:launch
echo Iron Colossus preview. Keep this window open during editing.
.iron\Scripts\python.exe -B scripts\colossus.py
if not errorlevel 1 exit /b
:fail
echo Check the error above. Setup requires Windows x64, uv, Node 22 and pnpm.
echo Run Start-Colossus.cmd setup to refresh the preview after updating.
pause
exit /b 1
