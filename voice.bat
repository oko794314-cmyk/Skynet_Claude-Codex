@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist .venv\Scripts\activate.bat (
  echo Спершу запусти setup.bat
  pause
  exit /b 1
)
call .venv\Scripts\activate.bat
rem voice.bat --wake : слухати постійно і реагувати на слово "Скайнет"
python -m skynet_core.voice %*
pause
