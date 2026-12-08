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
rem The site install if present, else the copies in this repository.
set "PROJECT=D:\Ceiyone\EurothermReviewerAutomationPython"
set "SERVER=D:\Ceiyone\ReportRunner\server.py"
if not exist "%PROJECT%\.venv\Scripts\python.exe" set "PROJECT=%~dp0..\EurothermReviewerAutomationPython"
if not exist "%SERVER%" set "SERVER=%~dp0..\ReportRunner\server.py"
start "Report Runner server" /min "%PROJECT%\.venv\Scripts\python.exe" "%SERVER%"

start "" "http://127.0.0.1:5173"
"%NODE%" node_modules\vite\bin\vite.js
pause
