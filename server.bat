@echo off
chcp 65001 >nul
cd /d "%~dp0"
call .venv\Scripts\activate.bat
echo API Скайнета: http://127.0.0.1:8770/docs
python -m skynet_core.server
