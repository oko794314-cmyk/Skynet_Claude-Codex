@echo off
chcp 65001 >nul
rem Starts the provider (gateway + tunnel + keep awake on the charger) hidden. It also starts at logon by itself.
start "" pythonw -I "%~dp0provider_run.py"
timeout /t 20 /nobreak >nul
python -I "%~dp0keys.py" url
pause
