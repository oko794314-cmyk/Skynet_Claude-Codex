@echo off
chcp 65001 >nul
cd /d "%~dp0desktop\src-tauri"
rem Вікно Скайнета (Tauri). Перший запуск збирає його кілька хвилин; ядро вікно запускає саме з .venv (setup.bat).
rem Щоб збирати не на диск C:, задай CARGO_TARGET_DIR, напр. set CARGO_TARGET_DIR=D:\cargo-target\skynet
cargo run --release
