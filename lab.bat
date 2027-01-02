@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Скайнет Лаб: найпростіший чат для перевірки агента (видно кожен крок). Окреме вікно, своє ядро на порту 8771.
rem Основну програму краще закрити: обидва ядра керують тим самим ПК і браузером Скайнета.
if not exist .venv\Scripts\python.exe (echo Спершу запусти setup.bat & pause & exit /b 1)

set "PORT=8771"
rem старе ядро Лабу, якщо лишилось
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"
for /f %%t in ('powershell -NoProfile -Command "[guid]::NewGuid().ToString('N')"') do set "SKYNET_API_TOKEN=%%t"
set "SKYNET_API_PORT=%PORT%"
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
start "Скайнет Лаб: ядро (не закривай, поки працюєш)" /min .venv\Scripts\python.exe -m skynet_core.server

powershell -NoProfile -Command "for ($i = 0; $i -lt 90; $i++) { try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:%PORT%/ui/lab.html -TimeoutSec 2 | Out-Null; exit 0 } catch { Start-Sleep -Milliseconds 500 } }; exit 1"
if errorlevel 1 (echo Ядро не запустилось. Подивись вікно «Скайнет Лаб: ядро». & pause & exit /b 1)

set "URL=http://127.0.0.1:%PORT%/ui/lab.html#skapi=http://127.0.0.1:%PORT%&sktoken=%SKYNET_API_TOKEN%"
start "" msedge --app="%URL%" --user-data-dir="%LOCALAPPDATA%\Skynet\lab-window" --window-size=1000,800

rem ярлик «Скайнет Лаб» на Робочому столі (один раз)
powershell -NoProfile -Command "$p = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Скайнет Лаб.lnk'; if (-not (Test-Path $p)) { $l = (New-Object -ComObject WScript.Shell).CreateShortcut($p); $l.TargetPath = '%~dp0lab.bat'; $l.WorkingDirectory = '%~dp0'; $l.IconLocation = '%~dp0desktop\src-tauri\icons\icon.ico'; $l.WindowStyle = 7; $l.Save() }"
