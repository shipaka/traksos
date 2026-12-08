@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0Capture-USB.ps1"
set "RESULT=%ERRORLEVEL%"
echo Exit code: %RESULT%
pause
exit /b %RESULT%
