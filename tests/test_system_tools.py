"""Everyday PC tools and the typing/focus guard pieces that do not need a real screen."""

from __future__ import annotations

from conftest import FakeBackend

from skynet_core import system_tools as st
from skynet_core.control import CONTROL
from skynet_core.desktop import Desktop, split_for_typing
from skynet_core.tools.base import ToolBox


def test_split_for_typing_keeps_text_and_cuts_at_spaces():
    text = " ".join(f"слово{i}" for i in range(40))
    parts = split_for_typing(text, 40)
    assert "".join(parts) == text and len(parts) > 5
    assert all(len(p) <= 40 for p in parts) and all(p.endswith(" ") for p in parts[:-1])
    assert split_for_typing("коротко") == ["коротко"]


async def test_typing_stops_when_focus_moves_mid_way(tmp_path):
    fb = FakeBackend()
    d = Desktop(fb, tmp_path)
    CONTROL.begin_task()
    assert (await d.focus_window("Блокнот")).startswith("OK")
    typed = []

    def type_then_switch(text):
        typed.append(text)
        fb.value += text
        if len(typed) == 2:
            fb.fg = "Інше вікно - Chrome"  # the person clicked elsewhere after the second piece

    fb.type_text = type_then_switch
    r = await d.type_text(" ".join(f"слово{i}" for i in range(60)))
    assert r.startswith("ПАУЗА") and "Встиг надрукувати" in r
    assert len(typed) == 2


async def test_refusals_and_permissions():
    assert (await st.open_url("file:///c:/")).startswith("ВІДМОВА")
    assert (await st.media_control("louder")).startswith("ПОМИЛКА")
    tools = {t.name: t for t in st.system_tools()}
    box = ToolBox(autonomy="auto")
    # reading the clipboard and force-closing always ask, even in auto mode
    assert box._needs_confirm(tools["clipboard_read"], {})
    assert box._needs_confirm(tools["close_program"], {"name": "notepad", "force": True})
    assert not box._needs_confirm(tools["close_program"], {"name": "notepad"})
    assert not box._needs_confirm(tools["weather"], {}) and tools["media_control"].risk == "read"


async def test_close_program_never_touches_windows_itself(monkeypatch):
    monkeypatch.setattr(st, "IS_WINDOWS", True)
    assert (await st.close_program("explorer")).startswith("ВІДМОВА")
    assert (await st.close_program("svchost.exe", force=True)).startswith("ВІДМОВА")
