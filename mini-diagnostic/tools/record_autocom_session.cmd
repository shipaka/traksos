@echo off
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  python autocom_capture_wizard.py
) else (
  py -3 autocom_capture_wizard.py
)
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
