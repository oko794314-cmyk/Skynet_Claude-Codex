@echo off
chcp 65001 >nul
call "%~dp0find-python.bat"
rem Makes a new API key for Skynet on another PC. The key is shown once and copied to the clipboard.
set "NAME=%~1"
if "%NAME%"=="" set /p NAME=Назва ключа (наприклад pc-home, без пробілів): 
"%PY%" -I "%~dp0keys.py" new %NAME%
echo.
pause
