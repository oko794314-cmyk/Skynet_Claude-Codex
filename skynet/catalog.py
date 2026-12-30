"""The catalog: every tool by section, with its permission level, plus an honest «can't do yet» list.

Built from the registry itself, so it never drifts from what the agent really has.
`python -m skynet --catalog` prints it as Markdown (docs/CATALOG.md is that output).
"""
from __future__ import annotations

from typing import Any

from .tools import base

SECTIONS: list[tuple[str, str, str]] = [
    ("apps", "🪟", "Програми й вікна"),
    ("screen", "👁", "Екран, мишка, клавіатура"),
    ("files", "📁", "Файли й диск"),
    ("office", "📊", "Документи, таблиці, презентації"),
    ("web", "🌐", "Інтернет і браузер"),
    ("messages", "✉️", "Повідомлення"),
    ("app", "🎨", "Сам застосунок"),
    ("media", "🎬", "Фільми, музика, звук"),
    ("ears", "👂", "Слух"),
    ("system", "⚙", "Система й термінал"),
    ("time", "⏰", "Нагадування й сповіщення"),
    ("memory", "🧠", "Пам'ять, нотатки, протоколи, калькулятор"),
]

LEVELS = {base.FREE: "🟢", base.SESSION: "🟡", base.ALWAYS: "🔴"}
LEVEL_TEXT = {base.FREE: "без питань", base.SESSION: "робить сам (термінал питає раз за сесію)", base.ALWAYS: "питає щоразу"}

# One short line a person understands, per section: what Skynet can do there.
CAN: dict[str, str] = {
    "apps": "відкрити/закрити програму, кілька одразу, згорнути все, перейти у вікно, надрукувати текст, гарячі клавіші",
    "screen": "подивитись на екран, прочитати кнопки вікна, клікнути за назвою, прокрутити, перетягнути, скрін у файл, скрін чи твоє фото з мітками «куди натиснути» в чаті",
    "files": "знайти, відкрити, прочитати (txt/docx/xlsx/pptx/pdf), записати, копіювати, перемістити, перейменувати, "
             "видалити в Кошик, zip, місце на дисках, найбільші файли, завантажити з інтернету",
    "office": "зробити презентацію, таблицю з формулами, документ Word; дописати рядки в наявну таблицю",
    "web": "пошук зі свіжими фактами й джерелами, перевірені посилання картками, прочитати сторінку чи PDF, свій браузер: кнопки й поля сайтів, "
           "погода, курс НБУ, клієнти з Google Карт у таблицю",
    "messages": "написати в Discord, Viber, Telegram, WhatsApp після твого «так» (на весь список одне «так»), переглянути вхідні",
    "app": "увімкнути чи створити режим («режим гри»), відкрити вкладку, фон, колір, таймер, тиша, запустити сценарій, нотатки",
    "media": "музика фоном у твоїй вкладці SoundCloud (на «включи музику» запропонує твоїх виконавців на вибір), фільм чи серіал на твоєму кіносайті, YouTube, гучність, пристрої звуку; "
             "подивитись відео й зробити з нього сценарій",
    "ears": "живі субтитри поверх будь-якої програми з перекладом, запис созвону чи лекції з підсумком, підсумок відео чи аудіофайлу, "
            "диктування в будь-яке вікно",
    "system": "стан ПК (процесор, пам'ять, відеокарта, батарея), що гальмує, завершити зависле, мережа й Wi-Fi, "
              "яскравість, налаштування, блокування, сон/вимкнення, команди PowerShell, буфер обміну",
    "time": "план дня й розклад одразу в «Ранку», нагадування й таймери («через 10 хв», «завтра о 9», щодня), сповіщення в кутку екрана",
    "memory": "план довгої задачі, факти про тебе, нотатки, режими й протоколи (свої ланцюжки дій без ШІ), точний калькулятор",
}

CANNOT: list[str] = [
    "💳 Платити чи купувати сам: доводить до кроку оплати й віддає тобі",
    "✉️ Відправляти повідомлення без твого «так»; пошта, GitHub, Notion та інші сервіси лише після підключення плагіна",
    "🔐 Заходити в твій особистий браузер (окрім музики у вкладці SoundCloud), паролі, ключі, банк: такі вікна навіть не фотографує",
    "🗑 Видаляти без твого «так»; і видалене йде в Кошик, не назавжди",
    "🎙 Самому заходити в дзвінок чи говорити в ньому: він слухає созвон на твоєму комп'ютері й робить підсумок",
    "📷 Бачити вебкамеру, генерувати картинки чи відео",
    "⏰ Нагадувати, коли Скайнет закритий: нагадування спрацює, щойно він знову запуститься",
    "🎮 Грати в ігри за тебе (лише запустити й налаштувати)",
    "🦠 Чіпати системні процеси й теки Windows: відмовляється сам",
]


def sections() -> list[dict[str, Any]]:
    out = []
    for key, icon, title in SECTIONS:
        tools = sorted((t for t in base.REGISTRY.values() if t.category == key),  # in the order they are written, whatever was imported first
                       key=lambda t: (t.func.__module__, t.func.__code__.co_firstlineno))
        if not tools:
            continue
        out.append({"key": key, "icon": icon, "title": title, "can": CAN.get(key, ""),
                    "tools": [{"name": t.name, "description": t.description, "level": t.level,
                               "raises": t.danger is not None, "timeout": t.timeout} for t in tools]})
    return out


def as_json() -> dict[str, Any]:
    secs = sections()
    return {"sections": secs, "cannot": CANNOT, "levels": {k: f"{LEVELS[k]} {v}" for k, v in LEVEL_TEXT.items()},
            "count": sum(len(s["tools"]) for s in secs)}


def short_text() -> str:
    """The answer to «що ти вмієш»: one line per section, then what it can't."""
    lines = ["Що я вмію:"]
    for s in sections():
        lines.append(f"{s['icon']} {s['title']}: {s['can']}")
    lines += ["", "Чого не вмію або не роблю сам:"] + CANNOT
    lines += ["", "🟢 роблю без питань · 🟡 питаю раз за сесію · 🔴 питаю щоразу (гроші, відправка, видалення)"]
    return "\n".join(lines)


def markdown() -> str:
    data = as_json()
    out = ["# Каталог інструментів Скайнета", "",
           f"Усього інструментів: **{data['count']}**. Рівні: 🟢 без питань · 🟡 питає раз за сесію · 🔴 питає щоразу. "
           "⚖ означає, що рівень залежить від аргументів (напр. перезапис файлу питає щоразу, а команда лише для читання не питає).", ""]
    for s in data["sections"]:
        out += [f"## {s['icon']} {s['title']}", "", s["can"], "", "| Інструмент | Що робить | Рівень | Ліміт |", "|---|---|---|---|"]
        for t in s["tools"]:
            desc = t["description"].replace("|", "/")
            out.append(f"| `{t['name']}` | {desc} | {LEVELS[t['level']]}{' ⚖' if t['raises'] else ''} | {int(t['timeout'])} с |")
        out.append("")
    out += ["## 🚫 Чого не вміє або не робить сам", ""] + [f"- {x}" for x in CANNOT] + [""]
    return "\n".join(out)


@base.tool("capabilities", "Що Скайнет вміє і чого не вміє (короткий список для людини).", {}, [], timeout=3, category="memory")
def capabilities() -> str:
    return short_text()
