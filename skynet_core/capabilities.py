"""What Skynet can and cannot do on this PC right now, and why.

Built from the tools that are really loaded and from the config, not from a hand-written promise. The same text
goes into the agent's system prompt (so it answers "what can you do?" truthfully and says "I can't, because ..."
instead of failing quietly), to GET /capabilities for the window, and to the agent zone."""

from __future__ import annotations

import os
import shutil
from typing import Any

# (group id, title, tools that prove it, what it means)
GROUPS: list[tuple[str, str, tuple[str, ...], str]] = [
    ("files", "Файли й термінал", ("read_file", "write_file", "run_command", "list_dir"),
     "читати, створювати й змінювати файли, запускати команди PowerShell і скрипти"),
    ("office", "Word, Excel, PowerPoint", ("office_read", "word_create", "excel_write", "powerpoint_create"),
     "читати документи, створювати Word і презентації, писати клітинки Excel без відкриття програм"),
    ("apps", "Програми й вікна", ("open_app", "find_app", "list_windows", "focus_window", "close_program"),
     "знаходити й запускати програми з меню «Пуск» і Store, перемикати, згортати й закривати вікна"),
    ("ui", "Кнопки, миша, клавіатура", ("ui_elements", "ui_click", "mouse_click", "type_text", "press_keys"),
     "натискати кнопки за назвою (без руху твоєї миші), клікати за координатами, друкувати текст, гарячі клавіші"),
    ("screen", "Бачити екран", ("look_at_screen", "screenshot"),
     "подивитись на весь екран через модель із зором"),
    ("web", "Інтернет", ("web_search", "fetch_page"), "шукати в інтернеті й читати сторінки, з посиланнями на джерела"),
    ("perplexity", "Відповіді Perplexity", ("ask_perplexity",),
     "готова свіжа відповідь із джерелами (новини, ціни, розклади); сторінки читаються у фоні"),
    ("protocols", "Протоколи", ("protocols_list", "protocol_create"),
     "твої власні ланцюжки дій без ШІ: «протокол робота» відкриває всі робочі програми й сайти; "
     "будуються у вузловому редакторі безкоштовно"),
    ("plugins", "Плагіни й MCP", ("plugins_list", "plugin_install", "mcp_add"),
     "ставити плагіни для програм (Word, Excel, OBS, Discord, Spotify...) і підключати будь-які MCP-сервери"),
    ("browser", "Браузер (сайти, форми)", ("browser_open", "browser_look", "browser_click"),
     "діяти на сайтах: заповнювати форми, шукати квитки; оплату й відправку лише з твого дозволу"),
    ("video", "Відео й сцени", ("find_video", "find_scene", "play_video_at"),
     "знайти локальне відео й відкрити потрібну сцену на точному часі"),
    ("memory", "Пам'ять", ("remember", "recall", "forget"), "запам'ятовувати факти про тебе між запусками"),
    ("notes", "Нотатки", ("note_write", "note_read", "notes_list"), "вести нотатки й конспекти в Markdown"),
    ("plans", "Нагадування й графік", ("add_reminder", "event_add", "list_reminders"),
     "нагадування, події, задачі за розкладом"),
    ("media", "Музика й гучність", ("media_control", "set_volume"), "пауза, наступний трек, гучність"),
    ("system", "Стан ПК", ("system_status",), "процесор, пам'ять, диски"),
    ("claude", "Задачі для Claude Code", ("queue_claude_task",), "ставити великі задачі з кодом у чергу для Claude Code"),
    ("workshop", "Нові інструменти", ("workshop_draft", "workshop_test"),
     "писати собі нові прості інструменти; перевірка лише в Docker"),
]

# Things the person asked for that are not built yet: said honestly, with what works instead today.
NOT_YET = [
    ("Шукати клієнтів і писати їм самостійно",
     "ще не зроблено: зараз можу знайти компанії в інтернеті й написати чернетки листів, а відправляєш ти"),
    ("Приймати оплату від клієнтів",
     "ще не зроблено: платіжні сервіси (Monobank-банка, Stripe, WayForPay) додамо плагіном; гроші завжди з твоїм «так»"),
    ("Повний режим «домашка»",
     "частково: знаходжу матеріал через Perplexity, пишу відповіді й конспекти у Word; перевірки задач і "
     "оформлення під вимоги вчителя ще немає"),
    ("Локальна велика модель (Qwen ~35B)",
     "пізніше: для неї замало 4 ГБ відеопам'яті, зараз мозок хмарний"),
]

ALWAYS_CANNOT = [
    ("Вводити паролі, дані карток, CVV і коди з SMS",
     "це правило безпеки: я доводжу до сторінки входу чи оплати, а вводиш ти"),
    ("Купувати, оплачувати чи надсилати повідомлення іншим без твого «так»",
     "кожна така дія питає окремого дозволу, навіть у режимі auto"),
    ("Проходити капчу", "капча саме для того, щоб це робила людина"),
    ("Керувати програмами, запущеними від адміністратора (диспетчер задач, інсталятори, запити UAC)",
     "Windows не дає звичайним програмам натискати в них, тут потрібен ти"),
    ("Повністю незалежна миша в іграх і малюванні",
     "кнопки, меню й посилання я натискаю без твоєї миші, але гра чи полотно приймають лише справжню мишу: "
     "я беру її на мить і повертаю курсор на місце"),
]


def _has(names: set[str], proofs: tuple[str, ...]) -> bool:
    return any(p in names for p in proofs)


def _all_tool_names(agent: Any) -> set[str]:
    names = set(getattr(getattr(agent, "tools", None), "tools", {}) or {})
    subs = getattr(agent, "subagents", None)
    if subs is not None and getattr(subs, "toolbox", None) is not None:
        names |= set(subs.toolbox.tools)  # in orchestrator mode the hands live in the subagents
    return names


def is_local(model: str) -> bool:
    from .zone import is_local_model

    return is_local_model(model or "")


def model_roles(cfg: Any, agent: Any = None) -> list[dict[str, Any]]:
    from .providers import missing_key

    chain = [getattr(cfg, "model", "") or "", *(getattr(cfg, "fallback_models", None) or [])]
    brain = next((m for m in chain if m and not missing_key(m)), chain[0])
    vision = getattr(cfg, "vision_model", "") or ""
    zone = getattr(agent, "zone", None) if agent is not None else None
    roles = [{
        "role": "Мозок",
        "model": brain,
        "local": is_local(brain),
        "does": "розуміє задачу, планує, викликає інструменти, відповідає в чаті",
        "sees_screen": False if vision else not is_local(brain),
        "waiting_for_key": chain[0] if brain != chain[0] else None,
        "note": ("екрана сам не бачить: коли треба подивитись, передає картинку моделі зору"
                 if vision else ("бачить знімки екрана сам" if not is_local(brain) else
                                 "екрана не бачить, а моделі зору не задано (SKYNET_VISION_MODEL)")),
    }]
    if vision or zone is not None:
        sees = getattr(zone, "model_name", "") or vision or brain
        roles.append({
            "role": "Зір",
            "model": sees,
            "local": is_local(sees),
            "does": "дивиться на екран і на зону агента, читає текст із картинки",
            "sees_screen": True,
            "note": "отримує кадр лише коли питання стосується екрана чи зони; на «привіт» не дивиться",
        })
    return roles


def capabilities(agent: Any, cfg: Any) -> dict[str, Any]:
    names = _all_tool_names(agent)
    can, cannot = [], []
    for gid, title, proofs, what in GROUPS:
        item = {"id": gid, "title": title, "what": what}
        if _has(names, proofs):
            can.append(item)
        else:
            cannot.append({**item, "why": _why_missing(gid, cfg)})
    if getattr(agent, "zone", None) is not None:
        can.append({"id": "zone", "title": "Зона агента (Ctrl+Alt+Z)",
                    "what": "дивитись на виділену ділянку екрана раз або наживо і відповідати, коли там щось змінюється"})
    else:
        cannot.append({"id": "zone", "title": "Зона агента", "what": "", "why": "керування ПК вимкнено (SKYNET_DESKTOP=0)"})
    for item in can:
        if item["id"] in ("web", "perplexity"):
            item["what"] += ("; пошуковик: Perplexity" if os.environ.get("PERPLEXITY_API_KEY") else
                             "; Perplexity без ключа через браузер Скайнета, з ключем стабільніше")
    can.append({"id": "choices", "title": "Багатокрокові задачі з вибором",
                "what": "показую варіанти (сеанси, товари, час) пронумерованим списком, ти кажеш «давай другий», "
                        "і я продовжую ту саму задачу"})
    limits = [{"title": t, "why": w} for t, w in ALWAYS_CANNOT]
    brain = getattr(cfg, "model", "")
    if is_local(brain):
        limits.append({"title": "Складні багатокрокові задачі з першої спроби",
                       "why": f"мозок зараз маленька локальна модель ({brain}): вона швидка й приватна, але помиляється "
                              "частіше за хмарні. Для складного додай ключ Gemini або іншого провайдера в «Провайдерах»"})
    return {"can": can, "cannot": cannot, "limits": limits, "not_yet": [{"title": t, "why": w} for t, w in NOT_YET],
            "models": model_roles(cfg, agent),
            "autonomy": getattr(cfg, "autonomy", "ask")}


def _why_missing(gid: str, cfg: Any) -> str:
    if gid in ("apps", "ui", "screen") and not getattr(cfg, "desktop", True):
        return "керування ПК вимкнено (SKYNET_DESKTOP=0)"
    if gid == "browser":
        return "немає Playwright або Microsoft Edge"
    if gid == "workshop" and not shutil.which("docker"):
        return "потрібен Docker Desktop для безпечної перевірки коду"
    if gid == "video":
        return "модуль відео не завантажився (бракує ffmpeg або залежностей)"
    return "інструмент не завантажився на цьому ПК"


def prompt_block(caps: dict[str, Any]) -> str:
    """Short text for the system prompt: what I can do, what I can't and why."""
    lines = ["Твої можливості на цьому ПК (кажи про них прямо, без «спробую»):"]
    lines += [f"- {c['title']}: {c['what']}" for c in caps["can"]]
    if caps["cannot"] or caps["limits"]:
        lines.append("Чого ти НЕ можеш (якщо просять, одразу чесно скажи «не можу, бо …» і запропонуй, що можна натомість):")
        lines += [f"- {c['title']}: {c['why']}" for c in caps["cannot"]]
        lines += [f"- {c['title']}: {c['why']}" for c in caps["limits"]]
    if caps.get("not_yet"):
        lines.append("Ще не зроблено (так і кажи, і пропонуй те, що вже працює):")
        lines += [f"- {c['title']}: {c['why']}" for c in caps["not_yet"]]
    for m in caps["models"]:
        lines.append(f"- {m['role']} ({m['model']}): {m['note']}")
    lines.append("На привітання й звичайну розмову відповідай розмовою: не дивись на екран і не викликай інструменти.")
    return "\n".join(lines)


def answer_text(caps: dict[str, Any]) -> str:
    """A ready answer to "what can you do?" (used without a model call, so it is always accurate)."""
    out = ["Ось що я вмію на твоєму ПК:"]
    out += [f"• {c['title']}: {c['what']}." for c in caps["can"]]
    if caps["cannot"] or caps["limits"]:
        out.append("\nЧого не роблю і чому:")
        out += [f"• {c['title']}: {c['why']}." for c in caps["cannot"] + caps["limits"]]
    if caps.get("not_yet"):
        out.append("\nЩе не вмію, але в планах:")
        out += [f"• {c['title']}: {c['why']}." for c in caps["not_yet"]]
    out.append("\nМоделі:")
    out += [f"• {m['role']}: {m['model']} ({'локально' if m['local'] else 'хмара'}). {m['note'][:1].upper() + m['note'][1:]}."
            for m in caps["models"]]
    return "\n".join(out)
