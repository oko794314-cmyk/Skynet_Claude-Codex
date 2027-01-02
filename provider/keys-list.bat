@echo off
chcp 65001 >nul
call "%~dp0find-python.bat"
"%PY%" -I "%~dp0keys.py" list
echo.
pause
