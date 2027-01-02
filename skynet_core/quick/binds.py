"""What a key or a mouse button does: one table for every quick action.

A bind is {"on": where it is pressed, "do": what happens}. "on" is a hotkey («ctrl+alt+w», «f8») or a mouse button with
the way it is pressed («mouse:back:hold», «mouse:middle:click»). "do" is one of ACTIONS, «sc:<scenario id>» or «my:<own action id>»."""

from __future__ import annotations

import re
from typing import Any

from ..control import normalize_hotkey

# id -> (short name for the menu, icon, what it does)
ACTIONS: dict[str, tuple[str, str, str]] = {
    "ring": ("Меню", "circle-dot", "Меню швидких дій"),
    "zone": ("Зона", "scan", "Виділити місце на екрані й спитати"),
    "words": ("Текст з екрана", "text", "Виділити місце й забрати з нього текст"),
    "captions": ("Субтитри", "captions", "Живі субтитри"),
    "dictate": ("Диктувати", "mic", "Диктувати в будь-яке вікно"),
    "record": ("Запис", "circle-stop", "Записати розмову з підсумком"),
    "talk": ("Розмова", "headphones", "Говорити з агентом голосом"),
    "ask": ("Спитати", "sparkles", "Рядок поверх усього"),
    "text": ("Текст", "type", "Переписати виділений текст"),
    "files": ("Файли", "repeat", "Перетворити виділені файли"),
    "clips": ("Копії", "copy", "Усе, що копіював"),
    "app": ("SkyNet", "app-window", "Показати чи сховати SkyNet"),
    "chat": ("Чат", "message-square", "Відкрити чат"),
    "stop": ("Стоп", "square", "Зупинити агента"),
    "desk": ("Стіл", "monitor", "Згорнути всі вікна"),
    "photo": ("Фото", "camera", "Знімок екрана"),
    "pause": ("Пауза", "pause", "Музика: пауза"),
    "next": ("Далі", "skip-forward", "Музика: наступна"),
    "prev": ("Назад", "skip-back", "Музика: попередня"),
    "louder": ("Гучніше", "volume-2", "Гучніше"),
    "quieter": ("Тихіше", "volume-1", "Тихіше"),
    "silent": ("Тиша", "volume-x", "Вимкнути звук"),
    "lock": ("Замок", "lock", "Заблокувати комп’ютер"),
    "layout": ("Розкладка", "languages", "Виправити «ghbdsn» на «привіт»"),
    "save": ("У нотатки", "notebook-text", "Виділений текст у нотатки"),
    "read": ("Вголос", "headphones", "Прочитати виділене вголос"),
    "top": ("Поверх", "pin", "Закріпити вікно поверх усіх"),
    "boss": ("Сховати", "eye-off", "Згорнути все й поставити музику на паузу"),
    "focus": ("Фокус", "timer", "Таймер на 25 хвилин"),
}
RING = ["zone", "captions", "dictate", "ask", "text", "clips", "record", "silent"]
# the line has two: Ctrl+Alt+Space is often taken by other assistants
DEFAULT = [("mouse:forward:hold", "ring"), ("mouse:back:hold", "zone"), ("ctrl+alt+q", "ring"), ("ctrl+alt+z", "zone"),
           ("ctrl+alt+c", "captions"), ("ctrl+alt+d", "dictate"), ("ctrl+alt+r", "record"), ("ctrl+alt+a", "talk"),
           ("ctrl+alt+space", "ask"), ("ctrl+alt+e", "ask"), ("ctrl+alt+w", "text"), ("ctrl+alt+x", "files"), ("ctrl+alt+v", "clips"),
           ("ctrl+alt+l", "layout"), ("ctrl+alt+n", "save")]
MAX = 36
MOUSE = re.compile(r"mouse:(back|forward|middle):(hold|click)")
# taken away from every program these would hurt more than help
KEEP = {"ctrl+c", "ctrl+v", "ctrl+x", "ctrl+z", "ctrl+y", "ctrl+a", "ctrl+s", "ctrl+f", "ctrl+t", "ctrl+w", "ctrl+n", "ctrl+p",
        "alt+f4", "alt+tab", "alt+esc", "ctrl+esc", "ctrl+shift+esc", "ctrl+alt+delete", "win+l", "win+d", "win+tab"}


def defaults() -> list[dict[str, str]]:
    return [{"on": on, "do": do} for on, do in DEFAULT]


def clean_on(on: Any, stop_key: str = "") -> str:
    """ValueError with a sentence for the person."""
    spec = str(on or "").strip().lower().replace(" ", "")
    if spec.startswith("mouse:"):
        if not MOUSE.fullmatch(spec):
            raise ValueError("Цю кнопку миші призначити не можна")
        return spec
    spec = normalize_hotkey(spec)
    first, _, key = spec.rpartition("+")
    if spec in KEEP:
        raise ValueError("Ця комбінація потрібна самому Windows і програмам. Обери іншу")
    if first == "shift" and len(key) == 1:
        raise ValueError("Так ти друкуєш великі літери. Додай Ctrl або Alt")
    if stop_key and spec == stop_key:
        raise ValueError("Ця комбінація завжди зупиняє агента")
    return spec


def clean(binds: Any, stop_key: str = "") -> list[dict[str, str]]:
    if not isinstance(binds, list) or len(binds) > MAX:
        raise ValueError(f"Не більше {MAX} кнопок")
    out: list[dict[str, str]] = []
    for b in binds:
        if not isinstance(b, dict):
            raise ValueError("Незрозуміла кнопка")
        do = str(b.get("do") or "")[:80]
        if do not in ACTIONS and not do.startswith(("sc:", "my:")):
            raise ValueError("Такої дії немає")
        on = clean_on(b.get("on"), stop_key)
        if any(x["on"] == on for x in out):
            raise ValueError("Ця кнопка вже робить інше")
        out.append({"on": on, "do": do})
    return out


def from_old(saved: dict[str, Any]) -> list[dict[str, str]]:
    """Settings of the first version: a key for each mode, switched-off modes, one side button for the ring."""
    keys, off = saved.get("keys") or {}, saved.get("off") or []
    side = saved.get("button", "forward")
    out, modes = [], ("text", "files", "clips", "ask", "ring")
    for b in defaults():
        do = b["do"]
        if b["on"].startswith("mouse:"):
            if side == "off":
                continue
            if side == "back":  # the menu stays where the person put it, the zone takes the other button
                b = {**b, "on": "mouse:back:hold" if do == "ring" else "mouse:forward:hold"}
        elif do in modes:
            if do in off:
                continue
            b = {**b, "on": str(keys.get(do) or b["on"])}
        if not any(x["on"] == b["on"] for x in out):
            out.append(b)
    return out


def for_mouse(binds: list[dict[str, str]], hold: int, games: bool) -> str:
    """The table for the shell's mouse hook (quick.rs): it answers Windows by itself, without asking the core."""
    rows = [f"{b['on'][6:]}={'ring' if b['do'] == 'ring' else 'fire'}" for b in binds if b["on"].startswith("mouse:")]
    return ";".join([f"hold={hold}", f"games={int(games)}", *rows])
