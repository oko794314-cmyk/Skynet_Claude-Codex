@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === Встановлення ядра Скайнета ===

set "PY="
rem litellm ще не підтримує Python 3.14+, тому шукаємо 3.13 / 3.12 / 3.11 / 3.10
for %%V in (3.13 3.12 3.11 3.10) do (
  if not defined PY py -%%V -c "" >nul 2>nul && set "PY=py -%%V"
)
if not defined PY where py >nul 2>nul && set "PY=py -3"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY (
  echo Python не знайдено. Встанови Python 3.12 або 3.13 ^(не 3.14^) з https://www.python.org/downloads/
  echo і постав галочку "Add python.exe to PATH". Потім запусти setup.bat ще раз.
  pause
  exit /b 1
)

if not exist .venv (
  %PY% -m venv .venv || (echo Не вдалося створити .venv & pause & exit /b 1)
)
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip >nul
pip install -e .[dev,voice,desktop,browser,office,agent] || (echo Помилка встановлення залежностей & pause & exit /b 1)
rem Браузер Скайнета працює через встановлений Microsoft Edge; Chromium качаємо лише якщо Edge немає
if not exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" if not exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" python -m playwright install chromium

if not exist .env copy .env.example .env >nul
echo.
echo Готово. Відкрий файл .env і впиши GEMINI_API_KEY (або налаштуй Ollama).
echo Потім запускай skynet.bat
pause
