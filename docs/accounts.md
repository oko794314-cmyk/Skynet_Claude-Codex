# Акаунти і Skynet Defense

База живе в `~/.skynet/accounts/accounts.db`, ключ до неї в `accounts.key` поруч (на Windows прив'язаний до користувача Windows). Без ключа базу не відкрити, тому для резервної копії потрібні обидва файли.

**Що де лежить.** Паролі: scrypt. Запасні коди, коди QR і ключі сеансів: HMAC-SHA256. Пошта, ім'я, фото, назви пристроїв, розмови й нотатки: AES-256-GCM. Відкритими лишаються випадкові id, дати, тип пристрою і назва тарифу. Шифрує сервер, тож власник сервера з ключем технічно може прочитати дані.

**Вхід на новому пристрої.** Після пароля потрібне одне з трьох: «так» на довіреному пристрої (вибрати число з екрана нового), код Skynet Defense (30 секунд, одноразовий) або запасний код. На акаунт щонайбільше 3 пристрої.

**Телефон або другий ПК.** Кнопка «Відкрити доступ» піднімає тунель Cloudflare лише до сервера акаунтів; ядро назовні не відкривається. Адреса нова після кожного запуску. Для постійної роботи потрібен окремий сервер:

    python -m skynet_core.accounts            # 127.0.0.1:8790, перед ним HTTPS
    SKYNET_ACCOUNTS_URL=https://...           # адреса, яка потрапляє в QR
    SKYNET_ACCOUNTS_CLOUDFLARE=1              # якщо він стоїть за Cloudflare: брати IP з CF-Connecting-IP

**Команди власника.**

    python -m skynet_core.accounts plan пошта "Pro" 2027-01-31
    python -m skynet_core.accounts freeze пошта
    python -m skynet_core.accounts unfreeze пошта

**API** (`/v1/...`, далі знадобиться сайту й мобільному застосунку): `register`, `login`, `google`, `claim`, `wait`, `reset`, `me`, `devices/{id}/remove`, `defense`, `invite`, `events`, `sync`, `password`, `recovery`, `logout`, `delete`. Сайт і телефон тримають ключ у HttpOnly-cookie і надсилають заголовок `X-Skynet-Web: 1`; застосунок використовує `Authorization: Bearer`.
