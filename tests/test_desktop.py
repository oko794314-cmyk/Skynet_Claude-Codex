from __future__ import annotations

import json

from conftest import ScriptedLLM, call
from PIL import Image

from skynet_core.agent import Agent
from skynet_core.desktop import Desktop
from skynet_core.tools import ToolBox


class FakeBackend:
    def __init__(self):
        self.log: list = []

    def screenshot(self):
        return Image.new("RGB", (2560, 1440), "navy")

    def screen_size(self):
        return 2560, 1440

    def click(self, x, y, button, clicks):
        self.log.append(("click", x, y, button, clicks))

    def move(self, x, y):
        self.log.append(("move", x, y))

    def scroll(self, amount):
        self.log.append(("scroll", amount))

    def hotkey(self, keys):
        self.log.append(("hotkey", keys))

    def type_text(self, text):
        self.log.append(("type", text))

    def windows(self):
        return [{"title": "Блокнот", "rect": [0, 0, 800, 600]}]

    def focus(self, title):
        return "Без назви - Блокнот" if "блокнот" in title.lower() else None

    def elements(self, window):
        return [{"name": "Файл", "type": "MenuItem", "center": [20, 40]}]

    def click_element(self, name, control_type, window):
        self.log.append(("ui_click", name, control_type))
        return name


async def test_desktop_tools(tmp_path):
    fb = FakeBackend()
    vision = ScriptedLLM(["Відкритий Блокнот. Кнопка «Зберегти» у (100, 50)."])
    d = Desktop(fb, tmp_path / "shots", vision)
    assert "2560x1440" in await d.screenshot()
    look = await d.look_at_screen("де кнопка зберегти?")
    assert "(100, 50)" in look and "2.000" in look  # 2560 -> 1280 means multiply by 2
    img_part = vision.calls[0]["messages"][0]["content"][1]
    assert img_part["image_url"]["url"].startswith("data:image/jpeg;base64,")
    assert "Блокнот" in await d.list_windows()
    assert "OK" in await d.focus_window("блокнот") and "немає" in await d.focus_window("Excel")
    assert json.loads(await d.ui_elements())[0]["name"] == "Файл"
    await d.ui_click("Файл", "MenuItem")
    assert "поза екраном" in await d.mouse_click(9999, 5)
    await d.mouse_click(10, 20, double=True)
    await d.press_keys("Ctrl + S")
    await d.type_text("Привіт, світе")
    assert ("click", 10, 20, "left", 2) in fb.log
    assert ("hotkey", ["ctrl", "s"]) in fb.log and ("type", "Привіт, світе") in fb.log
    assert len(list((tmp_path / "shots").glob("*.png"))) == 2


async def test_agent_drives_desktop_with_permissions(cfg, tmp_path):
    cfg.autonomy = "ask"
    fb = FakeBackend()
    asked: list[str] = []

    async def yes(d):
        asked.append(d)
        return True

    box = ToolBox("ask", confirm=yes)
    for t in Desktop(fb, tmp_path, None).tools():
        box.add(t)
    llm = ScriptedLLM([
        json.dumps({"needs_tools": True, "steps": ["знайти вікно", "надрукувати"]}),
        call("ui_elements"),
        call("type_text", text="нотатка"),
        "Надрукував.", json.dumps({"done": True}),
    ])
    r = await Agent(llm, box, cfg).run("надрукуй нотатка в блокноті")
    assert r.verified and ("type", "нотатка") in fb.log
    assert len(asked) == 1 and "type_text" in asked[0]  # looking is free, typing asks
