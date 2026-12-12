@echo off
setlocal
cd /d "%~dp0"
echo Iron Foundry preview at http://127.0.0.1:4286/src/foundry/index.html
echo If the preview is already running, use that address.
if not exist "dist\src\foundry\index.html" (
  call pnpm install --frozen-lockfile
  if errorlevel 1 exit /b 1
  call pnpm build
  if errorlevel 1 exit /b 1
)
call pnpm preview --port 4286 --strictPort --open /src/foundry/index.html
