"""Tool workshop: Skynet may draft a new tool, but nothing it writes runs or switches on by itself.

A draft is a small pure Python function `run(**args) -> str|dict` plus a description, an input schema, a result
description, a declared permission list and a unit test. The rules:

* Code is scanned (AST) before anything else. Only a short list of harmless modules is allowed, and no files,
  network, processes, `eval/exec`, dunder tricks or `getattr`. A tool that needs more is refused: a human writes it.
* Draft code and its test run ONLY in real isolation: a Docker container with no network, a read-only root, no
  capabilities, a memory and process cap, no environment variables, no home folder, and only the draft folder mounted
  read-only. Without Docker the draft is prepared and saved but not run, and the answer says so.
* Every version is stored separately and never edited. A new version is never active; activation is a separate
  action that always asks the person, needs a passed test of exactly that version (checked by hash) and does not
  widen any permission. An active tool runs in the same container, through the normal ToolBox executor, and asks
  before every call. The person can disable it or roll back to an earlier version.
"""

from __future__ import annotations

import ast
import asyncio
import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any, Callable

from .tools.base import Tool

ALLOWED_IMPORTS = {"math", "json", "re", "datetime", "decimal", "fractions", "statistics", "string", "textwrap", "itertools",
                   "functools", "collections", "typing", "unicodedata", "unittest", "tool"}
FORBIDDEN_NAMES = {"eval", "exec", "compile", "open", "__import__", "getattr", "setattr", "delattr", "globals", "locals", "vars",
                   "input", "breakpoint", "exit", "quit", "memoryview"}
NAME_RE = re.compile(r"^[a-z][a-z0-9_]{2,31}$")
IMAGE = "python:3.12-slim"
PERMISSIONS = {"none"}  # a workshop tool can only be pure: no files, network, system or secrets

HARNESS = '''import json, sys
import tool
args = json.loads(sys.stdin.read() or "{}")
out = tool.run(**args)
print(json.dumps(out, ensure_ascii=False, default=str))
'''


def scan_code(code: str, allow_test_modules: bool = False) -> list[str]:
    """Problems found in the code; an empty list means the scan is clean."""
    try:
        tree = ast.parse(code)
    except SyntaxError as e:
        return [f"синтаксична помилка: {e}"]
    bad: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for a in node.names:
                if a.name.split(".")[0] not in ALLOWED_IMPORTS:
                    bad.append(f"заборонений імпорт «{a.name}»")
        elif isinstance(node, ast.ImportFrom):
            if (node.module or "").split(".")[0] not in ALLOWED_IMPORTS or node.level:
                bad.append(f"заборонений імпорт «{node.module}»")
        elif isinstance(node, ast.Name) and node.id in FORBIDDEN_NAMES:
            bad.append(f"заборонена функція «{node.id}»")
        elif isinstance(node, ast.Attribute) and (node.attr.startswith("__") or node.attr in FORBIDDEN_NAMES):
            bad.append(f"заборонений доступ «.{node.attr}»")
        elif isinstance(node, ast.Name) and node.id.startswith("__") and node.id not in ("__name__", "__main__"):
            bad.append(f"заборонене ім'я «{node.id}»")
    return sorted(set(bad))


def digest(code: str, test: str, spec: dict[str, Any]) -> str:
    return hashlib.sha256(json.dumps([code, test, spec], sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def sandbox_args(folder: Path, command: list[str], docker: str = "docker") -> list[str]:
    """The exact container command: no network, read-only, no capabilities, no env, no home, only this folder mounted read-only."""
    return [docker, "run", "--rm", "-i", "--network", "none", "--read-only", "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges", "--memory", "128m", "--cpus", "0.5", "--pids-limit", "32",
            "--user", "65534:65534", "--tmpfs", "/tmp:size=8m,noexec", "-v", f"{folder.resolve()}:/work:ro", "-w", "/work",
            "-e", "PYTHONDONTWRITEBYTECODE=1", IMAGE, *command]


def docker_ready(docker: str = "docker") -> bool:
    if not shutil.which(docker):
        return False
    try:
        return subprocess.run([docker, "info"], capture_output=True, timeout=10).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


Runner = Callable[[Path, list[str], str], "tuple[int, str]"]   # (folder, command, stdin) -> (exit code, output)


def docker_runner(folder: Path, command: list[str], stdin: str) -> tuple[int, str]:
    try:
        p = subprocess.run(sandbox_args(folder, command), input=stdin, capture_output=True, text=True, timeout=30)
    except subprocess.TimeoutExpired:
        return 124, "перевищено час (30 с)"
    return p.returncode, (p.stdout + p.stderr)[-4000:]


class Workshop:
    def __init__(self, root: Path, runner: Runner | None = None, isolated: Callable[[], bool] | None = None):
        self.root = root
        self.runner = runner or docker_runner
        self.isolated = isolated or docker_ready
        self.index = root / "registry.json"

    # ---------- storage ----------

    def _load(self) -> dict[str, Any]:
        if self.index.is_file():
            try:
                return json.loads(self.index.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                pass
        return {}

    def _save(self, reg: dict[str, Any]) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        self.index.write_text(json.dumps(reg, ensure_ascii=False, indent=2), encoding="utf-8")

    def folder(self, name: str, version: int) -> Path:
        return self.root / name / f"v{version}"

    # ---------- actions ----------

    def draft(self, name: str, description: str, input_schema: dict[str, Any], result_description: str, code: str, test: str,
              permissions: list[str] | None = None) -> str:
        if not NAME_RE.match(name):
            return "Ім'я інструмента: малі латинські літери, цифри й _, 3-32 символи, з літери."
        permissions = permissions or ["none"]
        if set(permissions) - PERMISSIONS:
            return (f"Відмовлено: інструмент майстерні не може просити дозволи {sorted(set(permissions) - PERMISSIONS)}. "
                    "Файли, мережа, процеси й секрети лише в інструментах, які пише людина.")
        if not isinstance(input_schema, dict) or input_schema.get("type") != "object":
            return "input_schema має бути JSON-схемою типу object."
        problems = [*scan_code(code), *(f"тест: {p}" for p in scan_code(test))]
        if "def run(" not in code:
            problems.append("немає функції run(**args)")
        if problems:
            return "Чернетку НЕ збережено, перевірка коду знайшла:\n- " + "\n- ".join(problems)
        reg = self._load()
        entry = reg.setdefault(name, {"versions": {}, "active": None})
        version = max((int(v) for v in entry["versions"]), default=0) + 1
        spec = {"name": name, "description": description, "input_schema": input_schema, "result": result_description,
                "permissions": permissions}
        d = self.folder(name, version)
        d.mkdir(parents=True, exist_ok=True)
        (d / "tool.py").write_text(code, encoding="utf-8")
        (d / "test_tool.py").write_text(test, encoding="utf-8")
        (d / "harness.py").write_text(HARNESS, encoding="utf-8")
        (d / "spec.json").write_text(json.dumps(spec, ensure_ascii=False, indent=2), encoding="utf-8")
        entry["versions"][str(version)] = {"hash": digest(code, test, spec), "tested": False, "test_output": ""}
        self._save(reg)
        note = ("Ізоляція (Docker) є: можна запускати workshop_test." if self.isolated()
                else "Справжньої ізоляції (Docker без мережі) тут немає, тому код підготовлено, але НЕ запущено і активувати його не можна.")
        return f"Чернетку «{name}» v{version} збережено в {d}. Вона НЕ активна. {note}"

    def test(self, name: str, version: int | None = None) -> str:
        reg = self._load()
        entry = reg.get(name)
        if not entry:
            return f"Інструмента «{name}» немає."
        version = version or max(int(v) for v in entry["versions"])
        meta = entry["versions"].get(str(version))
        if meta is None:
            return f"Версії v{version} немає."
        d = self.folder(name, version)
        spec = json.loads((d / "spec.json").read_text(encoding="utf-8"))
        code, test = (d / "tool.py").read_text(encoding="utf-8"), (d / "test_tool.py").read_text(encoding="utf-8")
        if digest(code, test, spec) != meta["hash"]:
            return "Файли версії змінені після збереження: версія недійсна, створи нову."
        if problems := scan_code(code) + scan_code(test):
            return "Перевірка коду не пройшла:\n- " + "\n- ".join(problems)
        if not self.isolated():
            return "Тест НЕ запущено: немає справжньої ізоляції (Docker без мережі). Нічого не виконано."
        rc, out = self.runner(d, ["python", "-E", "-s", "-B", "-m", "unittest", "-q", "test_tool"], "")
        meta["tested"] = rc == 0
        meta["test_output"] = out[-500:]
        self._save(reg)
        return f"Тест v{version}: {'ПРОЙДЕНО' if rc == 0 else 'НЕ ПРОЙДЕНО'}\n{out[-500:]}"

    def activate(self, name: str, version: int) -> str:
        reg = self._load()
        entry = reg.get(name)
        meta = entry and entry["versions"].get(str(version))
        if not meta:
            return "Такої версії немає."
        if not meta["tested"]:
            return "Версію не можна активувати: тест у ізоляції не пройдено."
        if not self.isolated():
            return "Активувати не можна: інструмент виконується лише в ізоляції (Docker без мережі), а її зараз немає."
        d = self.folder(name, version)
        spec = json.loads((d / "spec.json").read_text(encoding="utf-8"))
        if digest((d / "tool.py").read_text(encoding="utf-8"), (d / "test_tool.py").read_text(encoding="utf-8"), spec) != meta["hash"]:
            return "Файли версії змінені після тесту: активація скасована."
        entry["previous"] = entry.get("active")
        entry["active"] = version
        self._save(reg)
        return f"OK: «{name}» v{version} активний як custom_{name} (з наступного запуску Скайнета); перед кожним викликом питатиму дозволу."

    def disable(self, name: str) -> str:
        reg = self._load()
        if name not in reg:
            return f"Інструмента «{name}» немає."
        reg[name]["active"] = None
        self._save(reg)
        return f"«{name}» вимкнено. Версії збережені."

    def rollback(self, name: str) -> str:
        reg = self._load()
        entry = reg.get(name)
        if not entry:
            return f"Інструмента «{name}» немає."
        prev = entry.get("previous")
        entry["active"], entry["previous"] = prev, None
        self._save(reg)
        return f"«{name}»: " + (f"повернено v{prev}." if prev else "попередньої активної версії не було, інструмент вимкнено.")

    def listing(self) -> str:
        reg = self._load()
        if not reg:
            return "Майстерня порожня."
        lines = []
        for n, e in reg.items():
            vs = ", ".join(f"v{v}{'✓' if m['tested'] else '·'}" for v, m in e["versions"].items())
            lines.append(f"- {n}: версії {vs}; активна: {('v' + str(e['active'])) if e['active'] else 'ні'}")
        return "\n".join(lines) + "\n(✓ тест пройдено в ізоляції, · не запускався)"

    # ---------- active tools ----------

    def active_tools(self) -> list[Tool]:
        out = []
        for name, entry in self._load().items():
            if entry.get("active"):
                out.append(self._as_tool(name, int(entry["active"])))
        return out

    def _as_tool(self, name: str, version: int) -> Tool:
        d = self.folder(name, version)
        spec = json.loads((d / "spec.json").read_text(encoding="utf-8"))

        async def call(**args: Any) -> str:
            if not self.isolated():
                return "Інструмент не виконано: немає ізоляції."
            rc, out = await asyncio.to_thread(self.runner, d, ["python", "-E", "-s", "-B", "harness.py"], json.dumps(args, ensure_ascii=False))
            return out.strip() if rc == 0 else f"ПОМИЛКА інструмента (код {rc}): {out[-300:]}"

        return Tool(f"custom_{name}", f"[власний інструмент v{version}] {spec['description']} Результат: {spec['result']}",
                    spec["input_schema"], call, "exec", "workshop",
                    sensitive_if=lambda a: "виконує код, написаний агентом (в ізоляції)")


def workshop_tools(ws: Workshop) -> list[Tool]:
    s = {"type": "string"}
    obj = lambda p, r=None: {"type": "object", "properties": p, "required": r or []}  # noqa: E731

    async def workshop_draft(name: str, description: str, input_schema: dict, result_description: str, code: str, test: str) -> str:
        return ws.draft(name, description, input_schema, result_description, code, test)

    async def workshop_test(name: str, version: int | None = None) -> str:
        return await asyncio.to_thread(ws.test, name, version)

    async def workshop_activate(name: str, version: int) -> str:
        return ws.activate(name, int(version))

    async def workshop_disable(name: str) -> str:
        return ws.disable(name)

    async def workshop_rollback(name: str) -> str:
        return ws.rollback(name)

    async def workshop_list() -> str:
        return ws.listing()

    always = lambda a: "змінює набір інструментів агента"  # noqa: E731
    return [
        Tool("workshop_draft", "Написати ЧЕРНЕТКУ нового інструмента (чиста функція run(**args), лише безпечні модулі, без файлів і мережі) "
             "з описом, схемою входу, описом результату і unittest-тестом. Нічого не запускає й не вмикає.",
             obj({"name": s, "description": s, "input_schema": {"type": "object"}, "result_description": s, "code": s, "test": s},
                 ["name", "description", "input_schema", "result_description", "code", "test"]), workshop_draft, "write", "workshop"),
        Tool("workshop_test", "Запустити тест чернетки в ізоляції (Docker без мережі). Без ізоляції нічого не виконує.",
             obj({"name": s, "version": {"type": "integer"}}, ["name"]), workshop_test, "read", "workshop"),
        Tool("workshop_activate", "Увімкнути перевірену версію чернетки як інструмент. Завжди питає дозволу людини.",
             obj({"name": s, "version": {"type": "integer"}}, ["name", "version"]), workshop_activate, "write", "workshop", sensitive_if=always),
        Tool("workshop_disable", "Вимкнути власний інструмент.", obj({"name": s}, ["name"]), workshop_disable, "write", "workshop"),
        Tool("workshop_rollback", "Повернути попередню активну версію власного інструмента.", obj({"name": s}, ["name"]), workshop_rollback,
             "write", "workshop", sensitive_if=always),
        Tool("workshop_list", "Показати чернетки й активні власні інструменти.", obj({}), workshop_list, "read", "workshop"),
    ]
