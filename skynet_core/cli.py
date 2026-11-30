"""Text chat with Skynet in the terminal:  python -m skynet_core"""

from __future__ import annotations

import asyncio
import json
import logging
import sys
from typing import Any

from rich.console import Console
from rich.markdown import Markdown
from rich.panel import Panel

from . import __version__
from .config import AUTONOMY_LEVELS, Config
from .session import open_agent

console = Console()

HELP = """Команди:
  /help            ця довідка
  /tools           список інструментів
  /mode <режим>    readonly | ask | auto  (зараз: {mode})
  /model <назва>   змінити модель (напр. ollama_chat/qwen3:4b)
  /reset           забути розмову
  /exit            вийти"""


def _short(value: Any, limit: int = 160) -> str:
    s = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    s = s.replace("\n", " ⏎ ")
    return s if len(s) <= limit else s[:limit] + "…"


def on_event(kind: str, data: Any) -> None:
    if kind == "plan":
        console.print("[bold cyan]План:[/]")
        for i, step in enumerate(data, 1):
            console.print(f"  [cyan]{i}.[/] {step}")
    elif kind == "tool_call":
        console.print(f"[yellow]→ {data['name']}[/] [dim]{_short(data['args'])}[/]")
    elif kind == "tool_result":
        style = "red" if data["result"].startswith(("ПОМИЛКА", "ВІДМОВА")) else "dim"
        console.print(f"  [{style}]{_short(data['result'], 220)}[/]")
    elif kind == "check":
        if data["done"]:
            console.print("[green]✓ Перевірка: виконано[/]")
        else:
            console.print(f"[red]✗ Перевірка: {data['problem']}[/]")
    elif kind == "retry":
        console.print(f"[magenta]↻ Спроба {data['attempt']}[/]")


async def confirm(description: str) -> bool:
    console.print(Panel(description, title="Потрібен дозвіл", border_style="yellow"))
    answer = await asyncio.to_thread(console.input, "[yellow]Дозволити? [т/Н]: [/]")
    return answer.strip().lower() in {"т", "так", "y", "yes", "д", "да", "+"}


async def chat() -> None:
    cfg = Config.load()
    console.print(Panel.fit(
        f"[bold]Скайнет[/] ядро {__version__}\nМодель: {cfg.model}\nРежим: {cfg.autonomy}\nРобоча тека: {cfg.workspace}\n"
        "Пиши задачу. /help для команд.", border_style="cyan"))
    async with open_agent(cfg, confirm=confirm, on_event=on_event) as (agent, mcp):
        for name, err in mcp.errors.items():
            console.print(f"[red]MCP сервер {name} не запустився: {err}[/]")
        if mcp.sessions:
            console.print(f"[dim]MCP сервери: {', '.join(mcp.sessions)}[/]")
        while True:
            try:
                text = (await asyncio.to_thread(console.input, "\n[bold green]Ти:[/] ")).strip()
            except (EOFError, KeyboardInterrupt):
                break
            if not text:
                continue
            if text.startswith("/"):
                cmd, _, arg = text.partition(" ")
                arg = arg.strip()
                if cmd in ("/exit", "/quit", "/вихід"):
                    break
                if cmd == "/help":
                    console.print(HELP.format(mode=agent.tools.autonomy))
                elif cmd == "/tools":
                    for t in agent.tools.tools.values():
                        console.print(f"  [cyan]{t.name}[/] [dim]({t.risk}, {t.source})[/] {t.description[:90]}")
                elif cmd == "/mode" and arg in AUTONOMY_LEVELS:
                    agent.tools.autonomy = arg
                    console.print(f"Режим: {arg}")
                elif cmd == "/model" and arg:
                    agent.llm.model = arg  # type: ignore[attr-defined]
                    console.print(f"Модель: {arg}")
                elif cmd == "/reset":
                    agent.reset()
                    console.print("Розмову забуто.")
                else:
                    console.print("Не знаю такої команди. /help")
                continue
            try:
                result = await agent.run(text)
                console.print(Panel(Markdown(result.answer or "(порожня відповідь)"), title="Скайнет", border_style="cyan"))
            except KeyboardInterrupt:
                console.print("[red]Перервано.[/]")
            except Exception as e:  # noqa: BLE001 - keep the chat alive
                console.print(f"[red]Помилка: {e}[/]")
    console.print("Бувай!")


def main() -> None:
    if sys.platform == "win32":
        # UTF-8 in the Windows console so Ukrainian text shows correctly
        try:
            sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
            sys.stdin.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
        except Exception:  # noqa: BLE001
            pass
    logging.basicConfig(level=logging.ERROR)
    try:
        asyncio.run(chat())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
