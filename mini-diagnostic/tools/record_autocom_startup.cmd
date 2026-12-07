@echo off
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  python autocom_startup_wizard.py
) else (
  py -3 autocom_startup_wizard.py
)
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
