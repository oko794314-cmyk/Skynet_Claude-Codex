@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist .venv\Scripts\activate.bat (
  echo Спершу запусти setup.bat
  pause
  exit /b 1
)
call .venv\Scripts\activate.bat
python -m skynet_core.telegram
pause
