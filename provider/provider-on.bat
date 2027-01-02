@echo off
chcp 65001 >nul
call "%~dp0find-python.bat"
rem Starts the provider (gateway + tunnel + keep awake on the charger) hidden. It also starts at logon by itself.
start "" "%PYW%" -I "%~dp0provider_run.py"
timeout /t 20 /nobreak >nul
"%PY%" -I "%~dp0keys.py" url
pause
