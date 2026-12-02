@echo off
title Report Runner UI
cd /d "%~dp0"

rem Node.js: from PATH, else the copy bundled with the local tools.
set "NODE=node"
where node >nul 2>nul || set "NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not "%NODE%"=="node" if not exist "%NODE%" (
  echo Node.js was not found. Install Node.js LTS from https://nodejs.org, then run npm install in this folder.
  pause
  exit /b 1
)
if not exist "node_modules\vite\bin\vite.js" (
  echo Packages are missing. Run npm install in this folder first.
  pause
  exit /b 1
)

rem The Report Runner server does the work. If it is already running, the new copy exits by itself.
start "Report Runner server" /min "D:\Ceiyone\EurothermReviewerAutomationPython\.venv\Scripts\python.exe" "D:\Ceiyone\ReportRunner\server.py"

start "" "http://127.0.0.1:5173"
"%NODE%" node_modules\vite\bin\vite.js
pause
