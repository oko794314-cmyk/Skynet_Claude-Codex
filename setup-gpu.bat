@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === CUDA-бібліотеки для швидкого розпізнавання мови на відеокарті NVIDIA (~1 ГБ) ===
call .venv\Scripts\activate.bat || (echo Спершу запусти setup.bat & pause & exit /b 1)
pip install -e .[gpu] || (echo Помилка встановлення & pause & exit /b 1)
echo Готово. voice.bat тепер має писати "Розпізнавання працює на CUDA".
pause
