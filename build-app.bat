@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Збирає Скайнет як звичайну програму: Скайнет.exe без консолі, ярлики на Робочому столі й у меню «Пуск».
rem Потім запускай ярлик «Скайнет», а не window.bat. Після оновлення коду запусти build-app.bat ще раз.
echo === Збираю програму Скайнет ===

if not exist .venv\Scripts\python.exe (
  echo Спершу запусти setup.bat
  pause
  exit /b 1
)
rem нові залежності після оновлення коду (нове ядро чату, голос): тихо, лише чого бракує
.venv\Scripts\python.exe -m pip install -q -e .[dev,voice,desktop,browser,office,agent] || (echo Не вдалося встановити залежності & pause & exit /b 1)
where cargo >nul 2>nul || (echo Потрібен Rust: https://rustup.rs & pause & exit /b 1)

pushd desktop\src-tauri
cargo build --release || (popd & echo Збірка не вдалася & pause & exit /b 1)
popd
set "TARGET=%CARGO_TARGET_DIR%"
if not defined TARGET set "TARGET=%~dp0desktop\src-tauri\target"
set "EXE=%TARGET%\release\skynet-desktop.exe"
if not exist "%EXE%" (echo Не знайдено %EXE% & pause & exit /b 1)

set "APPDIR=%LOCALAPPDATA%\Programs\Skynet"
if not exist "%APPDIR%" mkdir "%APPDIR%"
taskkill /im "Skynet.exe" /f >nul 2>nul
copy /y "%EXE%" "%APPDIR%\Skynet.exe" >nul || (echo Не вдалося скопіювати: закрий Скайнет і спробуй ще раз & pause & exit /b 1)
copy /y "desktop\src-tauri\icons\icon.ico" "%APPDIR%\Skynet.ico" >nul

rem де ядро і його Python: програма читає це під час запуску
if not exist "%LOCALAPPDATA%\Skynet" mkdir "%LOCALAPPDATA%\Skynet"
> "%LOCALAPPDATA%\Skynet\core-dir.txt" echo %~dp0.
> "%LOCALAPPDATA%\Skynet\core-python.txt" echo %~dp0.venv\Scripts\python.exe

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$s = New-Object -ComObject WScript.Shell; foreach ($d in @([Environment]::GetFolderPath('Desktop'), (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'))) { $l = $s.CreateShortcut((Join-Path $d 'Скайнет.lnk')); $l.TargetPath = '%APPDIR%\Skynet.exe'; $l.WorkingDirectory = '%APPDIR%'; $l.IconLocation = '%APPDIR%\Skynet.ico'; $l.Description = 'Скайнет'; $l.Save() }"

echo.
echo Готово: ярлик «Скайнет» на Робочому столі й у меню «Пуск».
start "" "%APPDIR%\Skynet.exe"
