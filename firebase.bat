@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  echo Спершу запусти setup.bat
  pause
  exit /b 1
)
where npx >nul 2>nul || if not exist "%ProgramFiles%\nodejs\npx.cmd" winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
.venv\Scripts\python.exe deploy\firebase\setup.py
pause
