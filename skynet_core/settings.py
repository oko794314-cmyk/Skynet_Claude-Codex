"""Skynet's own settings through one validated service, used by the UI (HTTP API) and by the agent alike.

What the agent may change is a short allow-list (voice, speech language, speech engine, wake word). Everything
about permissions, confirmations and access rules (autonomy mode, allowed folders and programs, the Stop and zone
hotkeys, local-only, whether desktop control or the browser exist at all) is read-only here for everyone: the
person changes it in `.env` or with `/mode` in the terminal, so the agent can neither widen its own access nor
switch off a confirmation. The model is not agent-writable either: the agent says where to change it.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from .config import AUTONOMY_LEVELS, Config
from .tools.base import Tool

FALLBACK_VOICES = ["uk-UA-OstapNeural", "uk-UA-PolinaNeural", "en-US-GuyNeural", "en-US-JennyNeural", "pl-PL-MarekNeural", "pl-PL-ZofiaNeural"]


@dataclass
class Spec:
    key: str
    label: str
    env: str
    where: str                                  # exact place to change it by hand
    agent_writable: bool = False
    writable: bool = True                       # False: protected, nobody changes it through the service
    choices: Callable[[], list[str]] | None = None
    check: Callable[[str], str | None] | None = None   # returns an error text or None
    ui_section: str = ""


def _voices() -> list[str]:
    try:
        import asyncio

        import edge_tts

        from concurrent.futures import ThreadPoolExecutor

        with ThreadPoolExecutor(1) as pool:  # a fresh loop in a worker thread: safe inside a running event loop
            found = pool.submit(lambda: asyncio.run(edge_tts.list_voices())).result(timeout=10)
        names = [v["ShortName"] for v in found if v["Locale"].startswith(("uk", "en-US", "pl"))]
        return names or FALLBACK_VOICES
    except Exception:  # noqa: BLE001 - offline or no edge-tts
        return FALLBACK_VOICES


def _choice(values: list[str]) -> Callable[[str], str | None]:
    return lambda v: None if v in values else f"має бути одним з: {', '.join(values)}"


def _lang(v: str) -> str | None:
    return None if len(v) in (2, 3) and v.isalpha() else "код мови з 2-3 літер, напр. uk, en, pl"


SPECS = [
    Spec("tts_voice", "Голос озвучки", "SKYNET_TTS_VOICE", "Налаштування → Голос; .env: SKYNET_TTS_VOICE", True, choices=_voices,
         check=lambda v: None if len(v) < 60 and v.replace("-", "").isalnum() else "некоректна назва голосу", ui_section="settings/voice"),
    Spec("tts_engine", "Рушій озвучки", "SKYNET_TTS", "Налаштування → Голос; .env: SKYNET_TTS", True, check=_choice(["edge", "piper", "none"]),
         ui_section="settings/voice"),
    Spec("stt_language", "Мова розпізнавання", "SKYNET_STT_LANGUAGE", "Налаштування → Голос; .env: SKYNET_STT_LANGUAGE", True, check=_lang,
         ui_section="settings/voice"),
    Spec("wake_word", "Слухати слово «Скайнет» постійно", "SKYNET_WAKE", "Налаштування → Голос; .env: SKYNET_WAKE (0 або 1)", True,
         check=_choice(["0", "1"]), ui_section="settings/voice"),
    # visible, but only the person changes these (the UI shows them; the agent cannot, nor can the HTTP API)
    Spec("model", "Модель", "SKYNET_MODEL", "Налаштування → Мозок → Модель; у терміналі `/model <назва>`; .env: SKYNET_MODEL",
         ui_section="settings/brain", writable=False),
    Spec("autonomy", "Режим дозволів", "SKYNET_AUTONOMY", "У терміналі `/mode ask|auto|readonly`; .env: SKYNET_AUTONOMY", writable=False,
         ui_section="settings/permissions"),
    Spec("search_roots", "Теки для пошуку файлів", "SKYNET_SEARCH_ROOTS", ".env: SKYNET_SEARCH_ROOTS", writable=False, ui_section="settings/permissions"),
    Spec("app_paths", "Додаткові теки програм", "SKYNET_APP_PATHS", ".env: SKYNET_APP_PATHS", writable=False, ui_section="settings/permissions"),
    Spec("stop_hotkey", "Гаряча клавіша «Стоп»", "SKYNET_STOP_HOTKEY", ".env: SKYNET_STOP_HOTKEY", writable=False, ui_section="settings/permissions"),
    Spec("local_only", "Лише локально", "SKYNET_LOCAL_ONLY", ".env: SKYNET_LOCAL_ONLY", writable=False, ui_section="settings/privacy"),
    Spec("desktop", "Керування ПК", "SKYNET_DESKTOP", ".env: SKYNET_DESKTOP", writable=False, ui_section="settings/permissions"),
    Spec("browser", "Браузер агента", "SKYNET_BROWSER", ".env: SKYNET_BROWSER", writable=False, ui_section="settings/permissions"),
]
BY_KEY = {s.key: s for s in SPECS}


class SettingsService:
    def __init__(self, cfg: Config, path: Path | None = None):
        self.cfg = cfg
        self.path = path or ((cfg.data_dir / "settings.json") if cfg.data_dir else None)
        self.values: dict[str, str] = {}
        if self.path and self.path.is_file():
            try:
                self.values = {k: str(v) for k, v in json.loads(self.path.read_text(encoding="utf-8")).items() if k in BY_KEY and BY_KEY[k].writable}
            except (OSError, json.JSONDecodeError):
                self.values = {}
        for k, v in self.values.items():
            self._apply(k, v)

    def _apply(self, key: str, value: str) -> None:
        os.environ[BY_KEY[key].env] = value  # the voice and speech modules read these when they start a session

    def current(self, key: str) -> str:
        spec = BY_KEY[key]
        if key in self.values:
            return self.values[key]
        c = self.cfg
        known: dict[str, Any] = {"model": c.model, "autonomy": c.autonomy, "search_roots": ";".join(map(str, c.search_roots)),
                                 "app_paths": ";".join(map(str, c.app_paths)), "stop_hotkey": c.stop_hotkey,
                                 "local_only": "1" if c.local_only else "0", "desktop": "1" if c.desktop else "0",
                                 "browser": "1" if c.browser else "0"}
        return str(known.get(key, os.environ.get(spec.env, "")))

    def describe(self, key: str | None = None) -> str:
        specs = [BY_KEY[key]] if key else SPECS
        lines = []
        for s in specs:
            who = "агент і ти" if s.agent_writable else ("лише ти, вручну" if not s.writable else "ти")
            lines.append(f"- {s.key} ({s.label}) = {self.current(s.key) or '(не задано)'}  [змінює: {who}]  де: {s.where}")
        return "\n".join(lines)

    def set(self, key: str, value: str, actor: str = "ui") -> tuple[bool, str]:
        spec = BY_KEY.get(key)
        if spec is None:
            return False, f"Невідомий параметр «{key}». Є: {', '.join(BY_KEY)}"
        if not spec.writable:
            return False, (f"«{spec.label}» зі списку захищених: його змінює лише людина вручну, "
                           f"ні агент, ні інтерфейс. Де: {spec.where}")
        if actor == "agent" and not spec.agent_writable:
            return False, f"Агент не змінює «{spec.label}». Де змінити: {spec.where}"
        value = str(value).strip()
        if spec.check and (err := spec.check(value)):
            return False, f"Некоректне значення для «{spec.label}»: {err}"
        self.values[key] = value
        self._apply(key, value)
        if self.path:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_text(json.dumps(self.values, ensure_ascii=False, indent=2), encoding="utf-8")
        return True, f"OK: «{spec.label}» = {value}. Діє з наступного голосового сеансу."

    def voices(self) -> list[str]:
        return (BY_KEY["tts_voice"].choices or (lambda: []))()


def settings_tools(svc: SettingsService, on_event: Callable[[str, Any], None] | None = None) -> list[Tool]:
    s = {"type": "string"}

    async def settings_list() -> str:
        return svc.describe()

    async def where_is_setting(key: str) -> str:
        spec = BY_KEY.get(key)
        if spec is None:
            return f"Невідомий параметр «{key}». Є: {', '.join(BY_KEY)}"
        if on_event:
            on_event("open_settings", {"section": spec.ui_section, "key": key})  # the UI can open this screen
        return f"«{spec.label}»: {spec.where}\nЗараз: {svc.current(key) or '(не задано)'}"

    async def list_voices() -> str:
        return f"Доступні голоси (зараз {svc.current('tts_voice')}):\n" + "\n".join(f"- {v}" for v in svc.voices())

    async def settings_set(key: str, value: str) -> str:
        if key == "tts_voice" and value not in svc.voices():
            return f"Голосу «{value}» немає в списку. Покажи list_voices і дай вибрати."
        return svc.set(key, value, actor="agent")[1]

    obj = lambda p, r=None: {"type": "object", "properties": p, "required": r or []}  # noqa: E731
    return [
        Tool("settings_list", "Показати налаштування Скайнета, хто їх може змінювати і де.", obj({}), settings_list, "read", "settings"),
        Tool("where_is_setting", "Де змінити налаштування (точний шлях); якщо є інтерфейс, відкриває потрібний екран. Напр. key=model.",
             obj({"key": s}, ["key"]), where_is_setting, "read", "settings"),
        Tool("list_voices", "Показати доступні голоси озвучки.", obj({}), list_voices, "read", "settings"),
        Tool("settings_set", "Змінити дозволене налаштування (голос, рушій озвучки, мова розпізнавання, слово-активатор). Дозволи, режим, "
             "теки, гарячі клавіші й модель агент змінити не може.", obj({"key": s, "value": s}, ["key", "value"]), settings_set, "write", "settings"),
    ]


__all__ = ["SettingsService", "settings_tools", "SPECS", "BY_KEY", "AUTONOMY_LEVELS"]
