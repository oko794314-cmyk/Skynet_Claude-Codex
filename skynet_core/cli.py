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
from .providers import PROVIDERS, expand, has_key, missing_key
from .reminders import windows_toast
from .session import make_scheduler, open_agent
from .telegram import telegram_notifier

console = Console()

HELP = """Команди:
  /help            ця довідка
  /tools           список інструментів
  /mode <режим>    readonly | ask | auto  (зараз: {mode})
  /providers       провайдери моделей і чи є ключ
  /model <назва>   змінити модель: groq, openrouter, cerebras... або повна назва (groq/llama-3.3-70b-versatile)
  /memory          що Скайнет пам'ятає про тебе
  /reminders       активні нагадування і задачі за розкладом
  /reset           очистити контекст (факти, історія, графік лишаються)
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
    elif kind == "delegate":
        console.print(f"[bold blue]⇢ субагент {data['agent']}:[/] [dim]{_short(data['task'], 200)}[/]")
    elif kind == "retry":
        console.print(f"[magenta]↻ Спроба {data['attempt']}[/]")


def show_providers(current: str) -> None:
    from rich.table import Table

    table = Table(title=f"Провайдери (зараз: {current})")
    for col in ("", "id", "назва", "модель за замовчуванням", "ключ", "примітка"):
        table.add_column(col)
    for p in PROVIDERS:
        ready = "[green]✓[/]" if has_key(p) else "[dim]·[/]"
        key = p.key_env or "не треба"
        note = ("безкоштовно; " if p.free else "") + p.note + (f"  {p.url}" if p.url else "")
        table.add_row(ready, p.id, p.title, f"{p.prefix}/{p.default_model}", key, note)
    console.print(table)
    console.print("[dim]Ключ вписується в .env, потім перезапуск. Змінити модель: /model groq[/]")


async def confirm(description: str) -> bool:
    console.print(Panel(description, title="Потрібен дозвіл", border_style="yellow"))
    answer = await asyncio.to_thread(console.input, "[yellow]Дозволити? [т/Н]: [/]")
    return answer.strip().lower() in {"т", "так", "y", "yes", "д", "да", "+"}


async def chat() -> None:
    cfg = Config.load()
    console.print(Panel.fit(
        f"[bold]Скайнет[/] ядро {__version__}\nМодель: {expand(cfg.model)}\nРежим: {cfg.autonomy}\nРобоча тека: {cfg.workspace}\n"
        "Пиши задачу. /help для команд.", border_style="cyan"))
    async with open_agent(cfg, confirm=confirm, on_event=on_event) as (agent, mcp):
        for name, err in mcp.errors.items():
            console.print(f"[red]MCP сервер {name} не запустився: {err}[/]")
        if mcp.sessions:
            console.print(f"[dim]MCP сервери: {', '.join(mcp.sessions)}[/]")

        async def to_console(message: str) -> None:
            console.print(Panel(message, border_style="magenta"))

        notifiers = [to_console, windows_toast]
        if tg := telegram_notifier():
            notifiers.append(tg)
        scheduler = make_scheduler(agent, notifiers)
        if scheduler:
            scheduler.start()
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
                    if agent.subagents:
                        for spec in agent.subagents.available():
                            names = ", ".join(agent.subagents.box_for(spec).tools)
                            console.print(f"[bold blue]субагент {spec.name}[/] [dim]{names}[/]")
                elif cmd == "/mode" and arg in AUTONOMY_LEVELS:
                    agent.tools.autonomy = arg
                    console.print(f"Режим: {arg}")
                elif cmd == "/providers":
                    show_providers(agent.llm.model)  # type: ignore[attr-defined]
                elif cmd == "/model" and arg:
                    agent.llm.model = expand(arg)  # type: ignore[attr-defined]
                    note = f" [red](немає ключа {k} у .env)[/]" if (k := missing_key(agent.llm.model)) else ""  # type: ignore[attr-defined]
                    console.print(f"Модель: {agent.llm.model}{note}")  # type: ignore[attr-defined]
                elif cmd == "/memory":
                    facts = agent.memory.facts(200) if agent.memory else []
                    for f in facts:
                        console.print(f"  [cyan][{f['id']}][/] {f['text']}")
                    console.print(f"[dim]{len(facts)} фактів. Забути: попроси «забудь факт N».[/]")
                elif cmd == "/reminders":
                    console.print(await agent.tools.call("list_reminders", {}))
                elif cmd == "/reset":
                    agent.reset()
                    console.print("Контекст очищено: новий чат. Факти, історія й нагадування лишились.")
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
        if scheduler:
            await scheduler.stop()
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
