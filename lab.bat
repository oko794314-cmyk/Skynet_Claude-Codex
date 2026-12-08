@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Skynet Lab: a simple chat window to test the agent. Needs .venv (setup.bat). Logs: %USERPROFILE%\.skynet\lab.log
if not exist .venv\Scripts\pythonw.exe (
  echo Run setup.bat first
  pause
  exit /b 1
)
start "" .venv\Scripts\pythonw.exe -m lab
