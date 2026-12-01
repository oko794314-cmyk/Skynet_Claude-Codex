"""Screen, mouse and keyboard. Windows first: UI Automation finds buttons by name (precise and fast);
looking at a screenshot with a vision model is the fallback.

Needs: pip install -e .[desktop]   (mss, pillow, pyautogui, pywinauto)
"""

from __future__ import annotations

import base64
import io
import json
import logging
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Protocol

from .llm import ChatModel
from .tools.base import Tool

log = logging.getLogger(__name__)
MAX_ELEMENTS = 150
VISION_WIDTH = 1280


class Backend(Protocol):
    def screenshot(self) -> Any: ...                      # PIL.Image of the whole screen
    def screen_size(self) -> tuple[int, int]: ...
    def click(self, x: int, y: int, button: str, clicks: int) -> None: ...
    def move(self, x: int, y: int) -> None: ...
    def scroll(self, amount: int) -> None: ...
    def hotkey(self, keys: list[str]) -> None: ...
    def type_text(self, text: str) -> None: ...
    def windows(self) -> list[dict[str, Any]]: ...
    def focus(self, title: str) -> str | None: ...
    def elements(self, window: str | None) -> list[dict[str, Any]]: ...
    def click_element(self, name: str, control_type: str | None, window: str | None) -> str: ...


class RealBackend:
    """pyautogui for mouse/keys, mss for screenshots, pywinauto UI Automation for windows and controls."""

    def __init__(self) -> None:
        import pyautogui

        pyautogui.FAILSAFE = True  # slam the mouse into a screen corner to stop Skynet
        pyautogui.PAUSE = 0.05
        self.pg = pyautogui

    def screenshot(self) -> Any:
        import mss
        from PIL import Image

        with mss.mss() as sct:
            shot = sct.grab(sct.monitors[1])
            return Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX")

    def screen_size(self) -> tuple[int, int]:
        w, h = self.pg.size()
        return int(w), int(h)

    def click(self, x: int, y: int, button: str, clicks: int) -> None:
        self.pg.click(x=x, y=y, button=button, clicks=clicks, interval=0.08)

    def move(self, x: int, y: int) -> None:
        self.pg.moveTo(x, y, duration=0.15)

    def scroll(self, amount: int) -> None:
        self.pg.scroll(amount)

    def hotkey(self, keys: list[str]) -> None:
        self.pg.hotkey(*keys)

    def type_text(self, text: str) -> None:
        if sys.platform == "win32":
            from pywinauto.keyboard import send_keys  # unicode-safe, unlike pyautogui.write

            escaped = "".join("{" + c + "}" if c in "{}+^%~()" else c for c in text)
            send_keys(escaped.replace("\n", "{ENTER}"), with_spaces=True, with_tabs=True, with_newlines=False, pause=0.01)
        else:
            self.pg.write(text, interval=0.01)

    # ---- UI Automation (Windows) ----

    def _desktop(self) -> Any:
        from pywinauto import Desktop

        return Desktop(backend="uia")

    def _window(self, title: str | None) -> Any:
        if not title:
            from pywinauto import Desktop
            import ctypes

            hwnd = ctypes.windll.user32.GetForegroundWindow()  # type: ignore[attr-defined]
            return Desktop(backend="uia").window(handle=hwnd)
        return self._desktop().window(title_re=f"(?i).*{_re_escape(title)}.*", found_index=0)

    def windows(self) -> list[dict[str, Any]]:
        out = []
        for w in self._desktop().windows():
            try:
                title = w.window_text()
                if title and w.is_visible():
                    r = w.rectangle()
                    out.append({"title": title, "rect": [r.left, r.top, r.right, r.bottom]})
            except Exception:  # noqa: BLE001 - windows come and go
                continue
        return out

    def focus(self, title: str) -> str | None:
        w = self._window(title)
        if w.get_show_state() == 2:  # minimized
            w.restore()
        w.set_focus()
        return w.window_text()

    def elements(self, window: str | None) -> list[dict[str, Any]]:
        w = self._window(window)
        out = []
        for el in w.descendants():
            try:
                info = el.element_info
                name = (info.name or "").strip()
                if not name or not el.is_visible():
                    continue
                r = el.rectangle()
                out.append({"name": name[:80], "type": info.control_type,
                            "center": [(r.left + r.right) // 2, (r.top + r.bottom) // 2]})
            except Exception:  # noqa: BLE001
                continue
            if len(out) >= MAX_ELEMENTS:
                break
        return out

    def click_element(self, name: str, control_type: str | None, window: str | None) -> str:
        w = self._window(window)
        crit: dict[str, Any] = {"title_re": f"(?i).*{_re_escape(name)}.*", "found_index": 0}
        if control_type:
            crit["control_type"] = control_type
        el = w.child_window(**crit)
        el.wait("visible", timeout=3)
        try:
            el.invoke()
        except Exception:  # noqa: BLE001 - not every control supports Invoke
            el.click_input()
        return el.element_info.name


def _re_escape(s: str) -> str:
    import re

    return re.escape(s)


class Desktop:
    def __init__(self, backend: Backend, shots_dir: Path, vision: ChatModel | None = None):
        self.b = backend
        self.shots_dir = Path(shots_dir)
        self.vision = vision

    def _save(self, img: Any) -> Path:
        self.shots_dir.mkdir(parents=True, exist_ok=True)
        path = self.shots_dir / f"screen_{datetime.now():%Y%m%d_%H%M%S_%f}.png"
        img.save(path)
        return path

    async def screenshot(self) -> str:
        img = self.b.screenshot()
        path = self._save(img)
        return f"OK: знімок екрана {img.size[0]}x{img.size[1]} збережено в {path}"

    async def look_at_screen(self, question: str = "Що зараз на екрані?") -> str:
        if self.vision is None:
            return "ПОМИЛКА: модель для зору не налаштована."
        img = self.b.screenshot()
        path = self._save(img)
        scale = min(1.0, VISION_WIDTH / img.size[0])
        small = img.resize((int(img.size[0] * scale), int(img.size[1] * scale))) if scale < 1 else img
        buf = io.BytesIO()
        small.convert("RGB").save(buf, format="JPEG", quality=80)
        b64 = base64.b64encode(buf.getvalue()).decode()
        prompt = (f"{question}\nЯкщо питають, куди клікнути, дай координати центру елемента в пікселях ЦЬОГО зображення "
                  f"({small.size[0]}x{small.size[1]}) у форматі (x, y).")
        reply = await self.vision.chat([{"role": "user", "content": [
            {"type": "text", "text": prompt},
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
        ]}])
        k = 1 / scale
        return (f"{reply.content}\n\n(Зображення зменшене: щоб отримати справжні координати для mouse_click, "
                f"помнож x і y на {k:.3f}. Знімок: {path})")

    async def list_windows(self) -> str:
        wins = self.b.windows()
        return "\n".join(f"- {w['title']}" for w in wins) or "Відкритих вікон не знайдено."

    async def focus_window(self, title: str) -> str:
        got = self.b.focus(title)
        return f"OK: активне вікно «{got}»" if got else f"Вікна з «{title}» у назві немає."

    async def ui_elements(self, window: str = "") -> str:
        els = self.b.elements(window or None)
        if not els:
            return "Елементів з назвами не знайдено. Спробуй look_at_screen."
        return json.dumps(els, ensure_ascii=False)

    async def ui_click(self, name: str, control_type: str = "", window: str = "") -> str:
        got = self.b.click_element(name, control_type or None, window or None)
        return f"OK: натиснуто «{got}»"

    async def mouse_click(self, x: int, y: int, button: str = "left", double: bool = False) -> str:
        w, h = self.b.screen_size()
        if not (0 <= x < w and 0 <= y < h):
            return f"ПОМИЛКА: ({x}, {y}) поза екраном {w}x{h}."
        self.b.click(int(x), int(y), button, 2 if double else 1)
        return f"OK: {'подвійний ' if double else ''}клік {button} у ({x}, {y})"

    async def mouse_move(self, x: int, y: int) -> str:
        self.b.move(int(x), int(y))
        return f"OK: курсор у ({x}, {y})"

    async def scroll(self, amount: int) -> str:
        self.b.scroll(int(amount))
        return f"OK: прокрутка {amount}"

    async def press_keys(self, keys: str) -> str:
        parts = [k.strip().lower() for k in keys.replace(" ", "").split("+") if k.strip()]
        if not parts:
            return "ПОМИЛКА: порожня комбінація."
        self.b.hotkey(parts)
        return f"OK: натиснуто {'+'.join(parts)}"

    async def type_text(self, text: str) -> str:
        self.b.type_text(text)
        return f"OK: надруковано {len(text)} символів"

    def tools(self) -> list[Tool]:
        def obj(props: dict[str, Any], req: list[str] | None = None) -> dict[str, Any]:
            return {"type": "object", "properties": props, "required": req or []}

        s = {"type": "string"}
        i = {"type": "integer"}
        return [
            Tool("screenshot", "Зробити знімок екрана у файл.", obj({}), self.screenshot, "read", "desktop"),
            Tool("look_at_screen", "Подивитись на екран моделлю із зором і отримати відповідь на питання про нього. "
                 "Використовуй, коли ui_elements не допомагає.", obj({"question": s}), self.look_at_screen, "read", "desktop"),
            Tool("list_windows", "Список відкритих вікон.", obj({}), self.list_windows, "read", "desktop"),
            Tool("focus_window", "Зробити вікно активним за частиною назви.", obj({"title": s}, ["title"]),
                 self.focus_window, "exec", "desktop"),
            Tool("ui_elements", "Кнопки, поля, пункти меню активного (або названого) вікна з назвами і координатами центру. "
                 "Перший вибір перед кліком.", obj({"window": s}), self.ui_elements, "read", "desktop"),
            Tool("ui_click", "Натиснути елемент вікна за назвою (точніше, ніж клік за координатами).",
                 obj({"name": s, "control_type": {"type": "string", "description": "Button, MenuItem, Edit, ListItem..."},
                      "window": s}, ["name"]), self.ui_click, "exec", "desktop"),
            Tool("mouse_click", "Клікнути мишею в точку екрана.",
                 obj({"x": i, "y": i, "button": {"type": "string", "enum": ["left", "right", "middle"]},
                      "double": {"type": "boolean"}}, ["x", "y"]), self.mouse_click, "exec", "desktop"),
            Tool("mouse_move", "Перемістити курсор.", obj({"x": i, "y": i}, ["x", "y"]), self.mouse_move, "exec", "desktop"),
            Tool("scroll", "Прокрутити колесом (додатнє вгору, від'ємне вниз).", obj({"amount": i}, ["amount"]),
                 self.scroll, "exec", "desktop"),
            Tool("press_keys", "Натиснути клавішу чи комбінацію: enter, esc, ctrl+s, alt+tab, win+r, ctrl+shift+esc.",
                 obj({"keys": s}, ["keys"]), self.press_keys, "exec", "desktop"),
            Tool("type_text", "Надрукувати текст у активне поле (українська підтримується).", obj({"text": s}, ["text"]),
                 self.type_text, "exec", "desktop"),
        ]


def desktop_tools(shots_dir: Path, vision: ChatModel | None) -> list[Tool]:
    """Desktop tools if the libraries and a screen are available, otherwise nothing."""
    try:
        backend = RealBackend()
    except Exception as e:  # noqa: BLE001 - no display or no packages: run without desktop control
        log.info("desktop control off: %s", e)
        return []
    return Desktop(backend, shots_dir, vision).tools()
