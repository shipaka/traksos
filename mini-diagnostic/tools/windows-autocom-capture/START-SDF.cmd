@echo off
setlocal
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if exist "%SystemRoot%\SysWOW64\WindowsPowerShell\v1.0\powershell.exe" set "PS=%SystemRoot%\SysWOW64\WindowsPowerShell\v1.0\powershell.exe"
if "%~1"=="" (
  "%PS%" -NoProfile -File "%~dp0Inspect-AutocomSdf.ps1"
) else (
  "%PS%" -NoProfile -File "%~dp0Inspect-AutocomSdf.ps1" -Root "%~1"
)
pause
