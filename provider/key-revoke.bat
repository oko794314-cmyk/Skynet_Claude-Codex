@echo off
chcp 65001 >nul
call "%~dp0find-python.bat"
"%PY%" -I "%~dp0keys.py" list
echo.
set "NAME=%~1"
if "%NAME%"=="" set /p NAME=Який ключ відкликати (назва): 
"%PY%" -I "%~dp0keys.py" revoke %NAME%
echo.
pause
