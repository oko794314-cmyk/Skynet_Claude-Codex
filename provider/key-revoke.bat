@echo off
chcp 65001 >nul
python -I "%~dp0keys.py" list
echo.
set "NAME=%~1"
if "%NAME%"=="" set /p NAME=Який ключ відкликати (назва): 
python -I "%~dp0keys.py" revoke %NAME%
echo.
pause
