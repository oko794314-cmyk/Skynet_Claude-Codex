# Провайдер Скайнета (Qwen на ноуті з власними API-ключами)

Qwen на ноуті працює як звичайний OpenAI-сумісний API: постійна адреса і окремий ключ `sk-skynet-…` для кожного ПК чи телефона.

```
Скайнет на будь-якому ПК ──HTTPS + ключ──> тунель ──> 127.0.0.1:8090 (skynet_provider.py) ──> 127.0.0.1:8080 llama-server
```

## Встановити (один раз, на ноуті)

```powershell
powershell -ExecutionPolicy Bypass -File provider\install.ps1            # тимчасовий тунель, як зараз
powershell -ExecutionPolicy Bypass -File provider\install.ps1 -Tunnel tailscale
```

Що робить установка:
- копіює файли в `C:\AI\provider`;
- додає автозапуск під час входу в Windows (без прав адміна);
- ставить на робочий стіл ярлики «Skynet - новий ключ», «Skynet - ключі» і «Skynet - відкликати ключ»;
- `qwen-remote-on.bat` / `qwen-remote-off.bat` тепер вмикають і вимикають провайдер (старі збережено як `*.old`).

Старий токен (`C:\AI\gateway-token.txt`) працює далі як ключ «старий-токен», поки його не відкличеш.

## Ключі

| Що | Як |
|---|---|
| Новий ключ | ярлик «Skynet - новий ключ» або `keys.py new pc-home`. Ключ видно лише раз, він одразу в буфері обміну |
| Ключ одразу у файл | `python keys.py new pc-home --save D:\skynet-home\qwen-token.txt` |
| Список і витрати | `python keys.py list` (самих ключів не показує, лише початок) |
| Відкликати | `python keys.py revoke pc-home`, діє одразу |
| Ліміти | `python keys.py limits pc-home --rpm 60 --daily-tokens 1000000` (0 = без ліміту) |
| Адреса | `python keys.py url` |

Ліміти за замовчуванням: 30 запитів за хвилину і 5000 запитів на день на ключ, токени без ліміту (додай `--daily-tokens`, якщо треба).
На ноуті зберігається лише SHA-256 ключа (`provider\keys.json`), витрати лежать у `provider\usage.json`.

## У Скайнеті

Провайдери → «Qwen4 35B»: адреса = `keys.py url` (з `/v1` в кінці), ключ = `sk-skynet-…` → «Перевірити».
Інші програми підключаються як до OpenAI: base URL, API key, модель `qwen4-35b`.

## Адреса (`C:\AI\provider\config.json`, поле `tunnel`)

- `tailscale`: Tailscale Funnel, адреса `https://<ноут>.<tailnet>.ts.net` ніколи не змінюється. Безкоштовно,
  потрібен акаунт Tailscale і один вхід на ноуті. На інших ПК нічого ставити не треба.
- `cloudflare`: свій домен у Cloudflare. Токен тунелю у `provider\cf-tunnel-token.txt`, адреса в `public_url`.
- `quick`: тимчасовий тунель `*.trycloudflare.com`, без акаунта, але після перезапуску ноута адреса нова.
- `none`: тільки цей ноут.

## Щоб ноут не засинав

Поки провайдер працює і ноут на зарядці, Windows не переходить у сон (`keep_awake`: `ac`, `always` або `off`).
Налаштування Windows не змінюються. Якщо закрити кришку, ноут засне, хіба що в Windows для кришки вибрано
«Нічого не робити». Модель сама вивантажується після 30 хв без запитів і прокидається з першим запитом.

Вимкнути все (наприклад, для ігор): `provider-off.bat`.
