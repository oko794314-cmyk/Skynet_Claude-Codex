@echo off
rem One-time setup of Sky 1.0 «hands» (small Qwen on this PC's GPU): see sky-hands-setup.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sky-hands-setup.ps1" %*
pause
