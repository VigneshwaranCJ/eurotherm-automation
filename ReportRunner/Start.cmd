@echo off
title Report Runner
cd /d "%~dp0"
start "" "http://127.0.0.1:8780"
rem The automation project: the site install if present, else the copy beside this folder.
set "PROJECT=D:\Ceiyone\EurothermReviewerAutomationPython"
if not exist "%PROJECT%\.venv\Scripts\python.exe" set "PROJECT=%~dp0..\EurothermReviewerAutomationPython"
"%PROJECT%\.venv\Scripts\python.exe" "%~dp0server.py"
pause
