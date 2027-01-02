# Вікно встановлення Скайнета

`Skynet-Setup.exe` і `Uninstall.exe`. Збирає `python scripts/build_release.py`.

- `stub/` це сам `Skynet-Setup.exe`: дістає зі свого кінця вікно і запускає його.
- `window/src/work.rs` файли (розпакувати, замінити, видалити), `win.rs` Windows (ярлики, реєстр, диски), `app.rs` вікно, `ui/` екрани.
- `Skynet-Setup.exe /S` ставить без вікна поверх старого і запускає Скайнет, так оновлюється програма. `/D=тека` інша тека.
- Поруч із ключами (`core/.env`) і власними плагінами нове лягає зверху, їх не чіпає. Чуже в теці не видаляє.
- Обране тло і маскот передаються програмі через `%LOCALAPPDATA%\Skynet\first.json` (`skynet_core/firstrun.py`).

Перевірки: `cargo test -p window --lib` і `node installer/check/ui.cjs [тека для знімків]`.
Екрани можна відкрити і в браузері: `?update`, `?space`, `?error`, `?phone`, `?bye`.
