@echo off
setlocal
cd /d "%~dp0"
if not exist "native\bin\Release\net10.0-windows\DeskPip.exe" (
    dotnet build native\DeskPip.csproj --configuration Release --nologo
    if errorlevel 1 (
        pause
        exit /b 1
    )
)
start "" "native\bin\Release\net10.0-windows\DeskPip.exe"
