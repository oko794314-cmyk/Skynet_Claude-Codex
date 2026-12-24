@echo off
rem Sky 1.0 «hands» (small Qwen) on this PC: see sky-hands-start.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sky-hands-start.ps1" %*
