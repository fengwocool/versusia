@echo off
setlocal
cd /d "%~dp0"

for %%I in ("%~dp0..\tools\node") do set "NODE_DIR=%%~fI"
if exist "%NODE_DIR%\node.exe" set "PATH=%NODE_DIR%;%PATH%"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Please install Node.js 22+ or update NODE_DIR in this file.
  pause
  exit /b 1
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo Installing dependencies, this may take a while...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto :fail
  call node node_modules\electron\install.js
  if errorlevel 1 goto :fail
)

call npm run build
if errorlevel 1 goto :fail

start "" "node_modules\electron\dist\electron.exe" . %*
exit /b 0

:fail
echo.
echo Failed to start Versusia Desktop.
pause
exit /b 1
