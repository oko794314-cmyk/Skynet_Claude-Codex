"""Каталог вузлів сценаріїв: опис для редактора (назва, категорія, порти, параметри) і чисті функції даних.

Керувальні вузли (умова, цикл, спроба, паралельно…) виконує рушій (`scenario_engine`), тут лише їхній опис.
Вузли даних — прості функції `(params, ctx) -> значення`: ні мережі, ні файлів, ні моделі, тому сценарій безкоштовний і швидкий.
"""

from __future__ import annotations

import ast
import base64
import hashlib
import json
import operator
import random
import re
import uuid
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import quote, unquote

WEEKDAYS_UK = ["понеділок", "вівторок", "середа", "четвер", "пʼятниця", "субота", "неділя"]


class NodeError(Exception):
    """Помилка вузла: сценарій зупиняється (або іде в «Помилка», якщо вузол у «Спробувати»)."""


def P(key: str, label: str, kind: str = "text", default: Any = "", **extra: Any) -> dict[str, Any]:
    return {"key": key, "label": label, "kind": kind, "default": default, **extra}


CATEGORIES: list[dict[str, str]] = [
    {"id": "flow", "label": "Потік", "color": "#e7b38a"},
    {"id": "vars", "label": "Змінні", "color": "#9bb7e8"},
    {"id": "text", "label": "Текст", "color": "#8fd0b0"},
    {"id": "data", "label": "Дані й списки", "color": "#c7a6e8"},
    {"id": "time", "label": "Час і дата", "color": "#e8c96b"},
    {"id": "net", "label": "Мережа й повідомлення", "color": "#e88f8f"},
]

OPS = ["==", "!=", ">", "<", ">=", "<=", "містить", "починається з", "закінчується на", "regex", "порожньо", "не порожньо", "істина", "хиба"]


def _n(id_: str, label: str, cat: str, icon: str, desc: str, params: list[dict[str, Any]] | None = None, ports: list[str] | None = None, **extra: Any) -> dict[str, Any]:
    return {"type": id_, "label": label, "category": cat, "icon": icon, "desc": desc, "params": params or [], "ports": ports or ["out"], **extra}


NODES: list[dict[str, Any]] = [
    # ---- потік ----
    _n("start", "Старт", "flow", "play", "Початок сценарію. Тут доступні дані запуску: {{input.text}}, {{input.rest}}, {{input.trigger}}.", ports=["out"], single=True),
    _n("hotkey", "Хоткей (запуск)", "flow", "key", "Глобальна гаряча клавіша: працює навіть коли вікно Скайнета сховане. Сценарій "
       "починається звідси, коли ти натискаєш її (замість «Старту» або разом із ним).",
       [P("keys", "Клавіші, напр. ctrl+alt+1", "text", "ctrl+alt+1")], ports=["out"], single=True, start=True),
    _n("result", "Результат", "flow", "flag", "Текст, який Skynet покаже після сценарію (у чаті чи сповіщенні).", [P("text", "Текст результату", "textarea", "Готово")]),
    _n("if", "Умова", "flow", "split", "Іде «Так» або «Ні» залежно від порівняння.",
       [P("left", "Ліворуч", "text", "{{last}}"), P("op", "Порівняння", "select", "==", options=OPS), P("right", "Праворуч", "text", "")], ["true", "false"], portLabels={"true": "Так", "false": "Ні"}),
    _n("switch", "Вибір", "flow", "split", "Порівнює значення з варіантами (по одному в рядку); інакше — «Інакше».",
       [P("value", "Значення", "text", "{{last}}"), P("cases", "Варіанти (рядок = варіант)", "textarea", "так\nні")], ["default"], dynamic="cases"),
    _n("loop", "Повторити N разів", "flow", "repeat", "Виконує гілку «Тіло» N разів. {{index}} — номер (з 0), потім іде «Готово».",
       [P("count", "Скільки разів", "number", 3)], ["body", "done"], portLabels={"body": "Тіло", "done": "Готово"}),
    _n("foreach", "Для кожного", "flow", "repeat", "Проходить список (рядок = елемент або JSON-масив). {{item}} і {{index}} доступні в «Тілі».",
       [P("items", "Список", "textarea", "{{last}}")], ["body", "done"], portLabels={"body": "Тіло", "done": "Готово"}),
    _n("while", "Поки умова", "flow", "repeat", "Повторює «Тіло», доки умова істинна (не більше 1000 разів).",
       [P("left", "Ліворуч", "text", ""), P("op", "Порівняння", "select", "==", options=OPS), P("right", "Праворуч", "text", "")], ["body", "done"], portLabels={"body": "Тіло", "done": "Готово"}),
    _n("break", "Перервати цикл", "flow", "stop", "Виходить із найближчого циклу.", ports=[]),
    _n("continue", "Наступна ітерація", "flow", "skip", "Переходить до наступного кроку циклу.", ports=[]),
    _n("wait", "Пауза", "flow", "clock", "Чекає вказаний час (секунди).", [P("seconds", "Секунди", "number", 5)]),
    _n("wait_until", "Чекати до часу", "flow", "clock", "Чекає до вказаного часу (до 24 год). Якщо час уже минув — до завтра.", [P("time", "Час HH:MM", "text", "09:00")]),
    _n("try", "Спробувати", "flow", "shield", "Виконує «Спроба»; якщо щось впало — «Помилка» ({{error}}), далі «Готово».",
       ports=["try", "catch", "done"], portLabels={"try": "Спроба", "catch": "Помилка", "done": "Готово"}),
    _n("parallel", "Паралельно", "flow", "branch", "Запускає гілки одночасно й чекає всіх, потім «Готово».", [P("branches", "Гілок", "number", 2)], ["b1", "b2", "done"], dynamic="branches", portLabels={"done": "Готово"}),
    # ---- дії вікна SkyNet і записані «Покажи раз» ----
    _n("act:type", "Надрукувати, де курсор", "flow", "text", "Друкує текст там, де стоїть курсор.",
       [P("value", "Текст", "textarea"), P("app", "У якій програмі", "text", "")]),
    *[_n(f"act:{kind}", label, "flow", icon, desc, [P("value", what, "text", "")]) for kind, label, icon, what, desc in (
        ("app", "Відкрити програму", "app-window", "Назва програми", "Запускає програму."),
        ("keys", "Натиснути клавіші", "keyboard", "Поєднання", "Натискає поєднання клавіш у вікні, що спереду."),
        ("click", "Клацнути мишкою", "mouse-pointer-click", "Місце (записується «Покажи раз»)", "Клацає в тому самому місці вікна програми."),
        ("drag", "Перетягнути", "mouse-pointer-click", "Місце (записується «Покажи раз»)", "Перетягує мишкою у вікні програми."),
        ("music", "Музика", "music", "play, pause чи next", "Вмикає, зупиняє або перемикає музику."),
        ("volume", "Гучність", "volume-2", "Від 0 до 100", "Ставить гучність."),
        ("warmth", "Тепліший екран", "sun", "Від 0 до 100", "Менше синього на екрані."),
        ("url", "Відкрити сайт", "globe", "Адреса", "Відкриває посилання."),
        ("speak", "Сказати вголос", "message-square", "Текст", "Скайнет каже це вголос."),
        ("timer", "Таймер", "timer", "Хвилини", "Запускає таймер."),
        ("scene", "Фон", "image", "Фон", "Міняє фон SkyNet."),
        ("quiet", "Не турбувати", "bell-off", "Хвилини (0 — знову турбувати)", "Тиша від сповіщень."),
        ("ask", "Дати завдання Скайнету", "bot", "Завдання", "Пише завдання агенту в чат, і він за нього береться."),
        ("plan", "Показати план", "list-checks", "", "Показує, що лишилось на сьогодні."))],
    _n("merge", "З'єднати", "flow", "merge", "Просто пропускає далі; зручно сходити гілки докупи.", ports=["out"]),
    _n("run_scenario", "Запустити сценарій", "flow", "link", "Виконує інший сценарій і бере його результат як {{last}}.",
       [P("name", "Назва або id сценарію", "text", ""), P("input", "Вхідний текст", "text", "{{last}}")]),
    _n("stop", "Зупинити", "flow", "stop", "Завершує сценарій (успішно чи з помилкою).", [P("ok", "Успішно", "bool", True), P("message", "Повідомлення", "text", "")], ports=[]),
    _n("comment", "Нотатка", "flow", "note", "Коментар на полотні — нічого не робить.", [P("text", "Текст", "textarea", "")]),
    _n("confirm", "Спитати «Так/Ні»", "flow", "help", "Показує запитання з кнопками. Виходи «Так» і «Ні». Потребує, щоб ти був поруч.",
       [P("question", "Запитання", "textarea", "Продовжити?")], ["yes", "no"], portLabels={"yes": "Так", "no": "Ні"}),
    # ---- змінні ----
    _n("set_var", "Записати змінну", "vars", "var", "Зберігає значення в змінну: потім {{назва}} або {{vars.назва}}.", [P("name", "Назва", "text", "x"), P("value", "Значення", "textarea", "{{last}}")]),
    _n("get_var", "Прочитати змінну", "vars", "var", "Віддає значення змінної далі.", [P("name", "Назва", "text", "x")]),
    _n("counter", "Лічильник", "vars", "plus", "Збільшує числову змінну на крок.", [P("name", "Змінна", "text", "n"), P("step", "Крок", "number", 1)]),
    _n("math", "Обчислити", "vars", "calc", "Вираз із числами: + − * / % ** (), min(), max(), abs(), round(), sqrt().", [P("expr", "Вираз", "text", "{{x}} * 2 + 1")]),
    _n("round", "Округлити", "vars", "calc", "Округлює число.", [P("value", "Число", "text", "{{last}}"), P("digits", "Знаків після коми", "number", 0)]),
    _n("compare", "Порівняти", "vars", "split", "Дає істина/хиба.", [P("left", "Ліворуч", "text", "{{last}}"), P("op", "Порівняння", "select", "==", options=OPS), P("right", "Праворуч", "text", "")]),
    _n("logic", "Логіка", "vars", "split", "І / АБО / НЕ / виключне АБО.", [P("a", "A", "text", "{{last}}"), P("op", "Дія", "select", "і", options=["і", "або", "не", "xor"]), P("b", "B", "text", "")]),
    _n("random_number", "Випадкове число", "vars", "dice", "Число в діапазоні.", [P("min", "Від", "number", 1), P("max", "До", "number", 100), P("integer", "Ціле", "bool", True)]),
    _n("random_choice", "Випадковий елемент", "vars", "dice", "Обирає один елемент зі списку.", [P("items", "Список", "textarea", "a\nb\nc")]),
    _n("uuid", "Унікальний id", "vars", "key", "Генерує випадковий ідентифікатор."),
    # ---- текст ----
    _n("template", "Текст із шаблону", "text", "text", "Складає текст зі змінних: Привіт, {{name}}!", [P("text", "Шаблон", "textarea", "{{last}}")]),
    _n("join_text", "Склеїти", "text", "text", "З'єднує елементи списку розділювачем.", [P("items", "Список", "textarea", "{{last}}"), P("sep", "Розділювач", "text", ", ")]),
    _n("split_text", "Розбити текст", "text", "text", "Ділить текст на список за розділювачем (порожньо = рядки).", [P("text", "Текст", "textarea", "{{last}}"), P("sep", "Розділювач", "text", "")]),
    _n("replace_text", "Замінити", "text", "text", "Замінює фрагмент усюди.", [P("text", "Текст", "textarea", "{{last}}"), P("find", "Що", "text", ""), P("with", "На що", "text", "")]),
    _n("regex_extract", "Знайти за regex", "text", "regex", "Перший збіг (група 0 — весь, 1 — перша дужка). Порожньо, якщо не знайдено.", [P("text", "Текст", "textarea", "{{last}}"), P("pattern", "Regex", "text", ""), P("group", "Група", "number", 0)]),
    _n("regex_test", "Збігається з regex?", "text", "regex", "Істина/хиба.", [P("text", "Текст", "textarea", "{{last}}"), P("pattern", "Regex", "text", "")]),
    _n("regex_replace", "Замінити за regex", "text", "regex", "Заміна за шаблоном (\\1 — група).", [P("text", "Текст", "textarea", "{{last}}"), P("pattern", "Regex", "text", ""), P("with", "На що", "text", "")]),
    _n("text_case", "Регістр і пробіли", "text", "text", "Перетворення тексту.", [P("text", "Текст", "textarea", "{{last}}"), P("mode", "Що зробити", "select", "trim", options=["trim", "upper", "lower", "title", "capitalize"])]),
    _n("text_length", "Довжина тексту", "text", "text", "Кількість символів.", [P("text", "Текст", "textarea", "{{last}}")]),
    _n("substring", "Частина тексту", "text", "text", "Підрядок від..до (порожньо = до кінця).", [P("text", "Текст", "textarea", "{{last}}"), P("start", "Від", "number", 0), P("end", "До", "text", "")]),
    _n("url_code", "URL-кодування", "text", "link", "Кодує або розкодовує текст для адреси.", [P("text", "Текст", "text", "{{last}}"), P("mode", "Режим", "select", "encode", options=["encode", "decode"])]),
    _n("base64", "Base64", "text", "key", "Кодує або розкодовує.", [P("text", "Текст", "text", "{{last}}"), P("mode", "Режим", "select", "encode", options=["encode", "decode"])]),
    _n("hash_text", "Хеш тексту", "text", "key", "md5 / sha1 / sha256.", [P("text", "Текст", "text", "{{last}}"), P("algo", "Алгоритм", "select", "sha256", options=["md5", "sha1", "sha256"])]),
    # ---- дані ----
    _n("json_parse", "JSON → дані", "data", "braces", "Розбирає JSON-текст.", [P("text", "JSON", "textarea", "{{last}}")]),
    _n("json_get", "Взяти з JSON", "data", "braces", "Шлях виду a.b[0].c.", [P("source", "JSON", "textarea", "{{last}}"), P("path", "Шлях", "text", "")]),
    _n("json_build", "Зібрати JSON", "data", "braces", "Рядки ключ=значення → JSON-об'єкт.", [P("pairs", "Пари (ключ=значення)", "textarea", "name={{name}}")]),
    _n("json_stringify", "Дані → JSON-текст", "data", "braces", "Перетворює значення в текст.", [P("value", "Значення", "textarea", "{{last}}"), P("pretty", "Красиво", "bool", False)]),
    _n("list_create", "Створити список", "data", "list", "Рядок = елемент.", [P("lines", "Елементи", "textarea", "a\nb\nc")]),
    _n("list_get", "Елемент списку", "data", "list", "За номером (з 0; −1 — останній).", [P("items", "Список", "textarea", "{{last}}"), P("index", "Номер", "number", 0)]),
    _n("list_length", "Довжина списку", "data", "list", "Скільки елементів.", [P("items", "Список", "textarea", "{{last}}")]),
    _n("list_slice", "Шматок списку", "data", "list", "Від..до.", [P("items", "Список", "textarea", "{{last}}"), P("start", "Від", "number", 0), P("end", "До", "text", "")]),
    _n("list_sort", "Сортувати список", "data", "list", "За зростанням чи спаданням.", [P("items", "Список", "textarea", "{{last}}"), P("desc", "За спаданням", "bool", False), P("numeric", "Як числа", "bool", False)]),
    _n("list_unique", "Унікальні", "data", "list", "Прибирає дублі.", [P("items", "Список", "textarea", "{{last}}")]),
    _n("list_filter", "Відфільтрувати", "data", "list", "Лишає елементи, що містять текст.", [P("items", "Список", "textarea", "{{last}}"), P("contains", "Містить", "text", ""), P("invert", "Навпаки (без цього)", "bool", False)]),
    _n("list_add", "Додати в список", "data", "list", "Додає елемент у кінець.", [P("items", "Список", "textarea", "{{last}}"), P("item", "Елемент", "text", "")]),
    # ---- час ----
    _n("now", "Зараз", "time", "clock", "Поточні дата й час у вказаному форматі.", [P("format", "Формат", "text", "%Y-%m-%d %H:%M")]),
    _n("date_add", "Додати до дати", "time", "clock", "Зсув дати (base: now або ISO).", [P("base", "Дата", "text", "now"), P("amount", "Скільки", "number", 1), P("unit", "Одиниця", "select", "days", options=["minutes", "hours", "days", "weeks"]), P("format", "Формат", "text", "%Y-%m-%d %H:%M")]),
    _n("date_format", "Форматувати дату", "time", "clock", "Із ISO-дати у потрібний формат.", [P("value", "Дата (ISO)", "text", "{{last}}"), P("format", "Формат", "text", "%d.%m.%Y")]),
    _n("weekday", "День тижня", "time", "clock", "Назва дня тижня (0 = понеділок у data).", [P("value", "Дата (ISO або now)", "text", "now")]),
    _n("date_diff", "Різниця дат", "time", "clock", "Різниця b − a в одиницях.", [P("a", "Від", "text", "now"), P("b", "До", "text", ""), P("unit", "Одиниця", "select", "minutes", options=["seconds", "minutes", "hours", "days"])]),
    # ---- мережа й повідомлення ----
    _n("http_request", "HTTP-запит", "net", "globe", "GET/POST/PUT/DELETE. Відповідь — текст; статус у {{ім'я.status}}.",
       [P("method", "Метод", "select", "GET", options=["GET", "POST", "PUT", "PATCH", "DELETE"]), P("url", "Адреса (https://…)", "text", ""), P("headers", "Заголовки (JSON)", "textarea", ""), P("body", "Тіло", "textarea", ""), P("timeout", "Таймаут, с", "number", 20)]),
    _n("notify", "Сповіщення", "net", "bell", "Показує сповіщення в острівці й у «Подіях».",
       [P("title", "Заголовок", "text", "Сценарій"), P("text", "Текст", "textarea", "{{last}}"), P("kind", "Тип", "select", "info", options=["info", "done", "alert", "message"])]),
    _n("log", "Запис у журнал", "net", "note", "Додає рядок у журнал запуску.", [P("text", "Текст", "textarea", "{{last}}")]),
]

BUILTIN_TYPES = {n["type"] for n in NODES}
NODE_BY_TYPE = {n["type"]: n for n in NODES}

# ---------------------------------------------------------------- шаблони


_TOKEN = re.compile(r"\{\{\s*(.+?)\s*\}\}")
_IDX = re.compile(r"\[(-?\d+)\]")


def _path_get(value: Any, path: str) -> Any:
    cur = value
    for part in [p for p in re.split(r"\.(?![^\[]*\])", path) if p]:
        m = re.match(r"^([^\[]*)((?:\[-?\d+\])*)$", part)
        if not m:
            return ""
        key, idx = m.group(1), _IDX.findall(m.group(2))
        if key:
            if isinstance(cur, dict):
                cur = cur.get(key, "")
            elif isinstance(cur, list) and key.lstrip("-").isdigit():
                cur = cur[int(key)] if -len(cur) <= int(key) < len(cur) else ""
            else:
                return ""
        for i in idx:
            n = int(i)
            if isinstance(cur, list) and -len(cur) <= n < len(cur):
                cur = cur[n]
            else:
                return ""
    return cur


def to_text(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    if isinstance(v, (dict, list)):
        return json.dumps(v, ensure_ascii=False)
    return str(v)


def to_list(v: Any) -> list[Any]:
    """Список із JSON-масиву, списку або тексту (рядок = елемент; кома — якщо рядок один)."""
    if isinstance(v, list):
        return v
    if v is None or v == "":
        return []
    t = str(v).strip()
    if t.startswith("["):
        try:
            data = json.loads(t)
            if isinstance(data, list):
                return data
        except ValueError:
            pass
    lines = [x.strip() for x in t.splitlines() if x.strip()]
    if len(lines) == 1 and "," in lines[0]:
        return [x.strip() for x in lines[0].split(",") if x.strip()]
    return lines


def to_num(v: Any) -> float:
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float)):
        return float(v)
    try:
        return float(str(v).strip().replace(",", ".").replace(" ", ""))
    except ValueError as exc:
        raise NodeError(f"Не число: «{to_text(v)[:40]}»") from exc


def truthy(v: Any) -> bool:
    if isinstance(v, str):
        return v.strip().lower() not in ("", "0", "false", "ні", "no", "хиба", "none", "null")
    return bool(v)


def compare(left: Any, op: str, right: Any) -> bool:
    if op == "істина":
        return truthy(left)
    if op == "хиба":
        return not truthy(left)
    if op == "порожньо":
        return to_text(left).strip() == ""
    if op == "не порожньо":
        return to_text(left).strip() != ""
    ls, rs = to_text(left), to_text(right)
    if op in ("==", "!=", ">", "<", ">=", "<="):
        try:
            a, b = to_num(left), to_num(right)
        except NodeError:
            a, b = ls.lower(), rs.lower()  # type: ignore[assignment]
        return {"==": a == b, "!=": a != b, ">": a > b, "<": a < b, ">=": a >= b, "<=": a <= b}[op]  # type: ignore[operator]
    if op == "містить":
        return rs.lower() in ls.lower()
    if op == "починається з":
        return ls.lower().startswith(rs.lower())
    if op == "закінчується на":
        return ls.lower().endswith(rs.lower())
    if op == "regex":
        try:
            return re.search(rs, ls) is not None
        except re.error as exc:
            raise NodeError(f"Некоректний regex: {exc}") from exc
    raise NodeError(f"Невідоме порівняння «{op}»")


# ---------------------------------------------------------------- безпечна математика

_BIN = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv, ast.Mod: operator.mod, ast.Pow: operator.pow, ast.FloorDiv: operator.floordiv}
_FN: dict[str, Callable[..., Any]] = {"min": min, "max": max, "abs": abs, "round": round, "int": int, "float": float, "sqrt": lambda x: x ** 0.5, "sum": lambda *a: sum(a)}


def safe_eval(expr: str) -> float:
    def ev(n: ast.AST) -> float:
        if isinstance(n, ast.Expression):
            return ev(n.body)
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)) and not isinstance(n.value, bool):
            return float(n.value)
        if isinstance(n, ast.BinOp) and type(n.op) in _BIN:
            a, b = ev(n.left), ev(n.right)
            if isinstance(n.op, ast.Pow) and (abs(b) > 64 or abs(a) > 1e9):
                raise NodeError("Завелике піднесення до степеня")
            return float(_BIN[type(n.op)](a, b))
        if isinstance(n, ast.UnaryOp) and isinstance(n.op, (ast.USub, ast.UAdd)):
            return -ev(n.operand) if isinstance(n.op, ast.USub) else ev(n.operand)
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in _FN and not n.keywords:
            return float(_FN[n.func.id](*[ev(a) for a in n.args]))
        raise NodeError("Вираз може містити лише числа, + - * / % ** і min/max/abs/round/sqrt")

    try:
        return ev(ast.parse(expr.strip().replace(",", ".") if "," in expr and "(" not in expr else expr.strip(), mode="eval"))
    except (SyntaxError, ZeroDivisionError, ValueError) as exc:
        raise NodeError(f"Не вдалося обчислити «{expr[:60]}»: {exc}") from exc


# ---------------------------------------------------------------- час


def parse_dt(v: Any, now: datetime) -> datetime:
    s = to_text(v).strip()
    if s.lower() in ("", "now", "зараз"):
        return now
    for fmt in ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d", "%d.%m.%Y %H:%M", "%d.%m.%Y"):
        try:
            return datetime.strptime(s[:19] if "T" in s and len(s) > 19 else s, fmt)
        except ValueError:
            continue
    try:
        return datetime.fromisoformat(s)
    except ValueError as exc:
        raise NodeError(f"Не розумію дату «{s[:40]}»") from exc


# ---------------------------------------------------------------- чисті вузли


def _json_path(p: dict[str, Any], _c: Any) -> Any:
    src = p.get("source")
    if isinstance(src, str):
        try:
            src = json.loads(src)
        except ValueError as exc:
            raise NodeError("Джерело не є JSON") from exc
    return _path_get(src, to_text(p.get("path")))


def _list_slice(items: list[Any], p: dict[str, Any]) -> list[Any]:
    end = p.get("end")
    return items[int(to_num(p.get("start") or 0)) : (int(to_num(end)) if to_text(end).strip() != "" else None)]


def _regex(p: dict[str, Any]) -> re.Pattern[str]:
    try:
        return re.compile(to_text(p.get("pattern")))
    except re.error as exc:
        raise NodeError(f"Некоректний regex: {exc}") from exc


def _json_build(p: dict[str, Any], _c: Any) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for line in to_text(p.get("pairs")).splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def _regex_extract(p: dict[str, Any], _c: Any) -> str:
    m = _regex(p).search(to_text(p.get("text")))
    if not m:
        return ""
    g = int(to_num(p.get("group") or 0))
    return m.group(g) if g <= (m.re.groups) else ""


def _round(p: dict[str, Any], _c: Any) -> float:
    v = round(to_num(p.get("value")), int(to_num(p.get("digits") or 0)))
    return int(v) if int(to_num(p.get("digits") or 0)) <= 0 else v


def _logic(p: dict[str, Any], _c: Any) -> bool:
    a, b, op = truthy(p.get("a")), truthy(p.get("b")), p.get("op")
    return {"і": a and b, "або": a or b, "не": not a, "xor": a != b}.get(op, a)  # type: ignore[arg-type]


def _text_case(p: dict[str, Any], _c: Any) -> str:
    t, m = to_text(p.get("text")), p.get("mode")
    return {"trim": t.strip(), "upper": t.upper(), "lower": t.lower(), "title": t.title(), "capitalize": t[:1].upper() + t[1:]}.get(m, t)  # type: ignore[arg-type]


def _url_code(p: dict[str, Any], _c: Any) -> str:
    return quote(to_text(p.get("text")), safe="") if p.get("mode") != "decode" else unquote(to_text(p.get("text")))


def _base64(p: dict[str, Any], _c: Any) -> str:
    t = to_text(p.get("text"))
    try:
        return base64.b64encode(t.encode()).decode() if p.get("mode") != "decode" else base64.b64decode(t.encode()).decode("utf-8", "replace")
    except ValueError as exc:
        raise NodeError("Некоректний base64") from exc


def _date_add(p: dict[str, Any], c: Any) -> str:
    base = parse_dt(p.get("base"), c.now())
    amount = to_num(p.get("amount"))
    d = base + timedelta(**{str(p.get("unit") or "days"): amount})
    return d.strftime(to_text(p.get("format")) or "%Y-%m-%d %H:%M")


def _date_diff(p: dict[str, Any], c: Any) -> float:
    secs = (parse_dt(p.get("b"), c.now()) - parse_dt(p.get("a"), c.now())).total_seconds()
    div = {"seconds": 1, "minutes": 60, "hours": 3600, "days": 86400}.get(str(p.get("unit")), 60)
    return round(secs / div, 3)


def _random_number(p: dict[str, Any], _c: Any) -> float:
    lo, hi = to_num(p.get("min")), to_num(p.get("max"))
    if lo > hi:
        lo, hi = hi, lo
    return random.randint(int(lo), int(hi)) if p.get("integer", True) else round(random.uniform(lo, hi), 4)


def _list_sort(p: dict[str, Any], _c: Any) -> list[Any]:
    items = to_list(p.get("items"))
    key = (lambda x: to_num(x)) if p.get("numeric") else (lambda x: to_text(x).lower())
    return sorted(items, key=key, reverse=bool(p.get("desc")))


def _list_unique(p: dict[str, Any], _c: Any) -> list[Any]:
    seen: set[str] = set()
    out: list[Any] = []
    for x in to_list(p.get("items")):
        k = to_text(x)
        if k not in seen:
            seen.add(k)
            out.append(x)
    return out


def _list_filter(p: dict[str, Any], _c: Any) -> list[Any]:
    needle = to_text(p.get("contains")).lower()
    return [x for x in to_list(p.get("items")) if (needle in to_text(x).lower()) != bool(p.get("invert"))]


def _list_get(p: dict[str, Any], _c: Any) -> Any:
    items = to_list(p.get("items"))
    i = int(to_num(p.get("index") or 0))
    if not -len(items) <= i < len(items):
        raise NodeError(f"У списку немає елемента {i} (довжина {len(items)})")
    return items[i]


PURE: dict[str, Callable[[dict[str, Any], Any], Any]] = {
    "template": lambda p, c: to_text(p.get("text")),
    "join_text": lambda p, c: to_text(p.get("sep")).join(to_text(x) for x in to_list(p.get("items"))),
    "split_text": lambda p, c: to_text(p.get("text")).split(to_text(p.get("sep"))) if to_text(p.get("sep")) else to_text(p.get("text")).splitlines(),
    "replace_text": lambda p, c: to_text(p.get("text")).replace(to_text(p.get("find")), to_text(p.get("with"))),
    "regex_extract": _regex_extract,
    "regex_test": lambda p, c: _regex(p).search(to_text(p.get("text"))) is not None,
    "regex_replace": lambda p, c: _regex(p).sub(to_text(p.get("with")), to_text(p.get("text"))),
    "text_case": _text_case,
    "text_length": lambda p, c: len(to_text(p.get("text"))),
    "substring": lambda p, c: to_text(p.get("text"))[int(to_num(p.get("start") or 0)) : (int(to_num(p["end"])) if to_text(p.get("end")).strip() != "" else None)],
    "url_code": _url_code,
    "base64": _base64,
    "hash_text": lambda p, c: hashlib.new(str(p.get("algo") or "sha256"), to_text(p.get("text")).encode()).hexdigest(),
    "json_parse": lambda p, c: json.loads(to_text(p.get("text"))) if to_text(p.get("text")).strip() else None,
    "json_get": _json_path,
    "json_build": _json_build,
    "json_stringify": lambda p, c: json.dumps(p.get("value"), ensure_ascii=False, indent=2 if p.get("pretty") else None),
    "list_create": lambda p, c: [x.strip() for x in to_text(p.get("lines")).splitlines() if x.strip()],
    "list_get": _list_get,
    "list_length": lambda p, c: len(to_list(p.get("items"))),
    "list_slice": lambda p, c: _list_slice(to_list(p.get("items")), p),
    "list_sort": _list_sort,
    "list_unique": _list_unique,
    "list_filter": _list_filter,
    "list_add": lambda p, c: [*to_list(p.get("items")), p.get("item")],
    "math": lambda p, c: _clean_num(safe_eval(to_text(p.get("expr")))),
    "round": _round,
    "compare": lambda p, c: compare(p.get("left"), to_text(p.get("op")), p.get("right")),
    "logic": _logic,
    "random_number": _random_number,
    "random_choice": lambda p, c: random.choice(to_list(p.get("items"))) if to_list(p.get("items")) else "",
    "uuid": lambda p, c: uuid.uuid4().hex,
    "now": lambda p, c: c.now().strftime(to_text(p.get("format")) or "%Y-%m-%d %H:%M"),
    "date_add": _date_add,
    "date_format": lambda p, c: parse_dt(p.get("value"), c.now()).strftime(to_text(p.get("format")) or "%d.%m.%Y"),
    "weekday": lambda p, c: WEEKDAYS_UK[parse_dt(p.get("value"), c.now()).weekday()],
    "date_diff": _date_diff,
}


def _clean_num(x: float) -> float | int:
    return int(x) if float(x).is_integer() and abs(x) < 1e15 else round(x, 10)


def tool_node_type(name: str) -> str:
    return f"tool:{name}"
