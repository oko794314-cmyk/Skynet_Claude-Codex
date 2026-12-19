@echo off
chcp 65001 >nul
python -I "%~dp0keys.py" list
echo.
pause
