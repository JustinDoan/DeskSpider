@echo off
setlocal
cd /d "%~dp0"
set "LDG_PORT=4372"
node launch.mjs
if errorlevel 1 (
    pause
    exit /b 1
)
start "" "http://127.0.0.1:4372/play"
