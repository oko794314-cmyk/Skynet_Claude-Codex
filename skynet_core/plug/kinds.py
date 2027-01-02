"""One tool of a plugin, and what it does to the world: read, write (changes something) or send (sends, publishes,
buys, deletes, runs code). The kind decides whether the person is asked, so a doubtful tool gets the stricter one."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

READ, WRITE, SEND = "read", "write", "send"

_SEND = {"delete", "remove", "trash", "purge", "drop", "destroy", "erase", "wipe", "clear", "uninstall", "send", "post", "publish", "reply",
         "comment", "merge", "pay", "payment", "buy", "purchase", "order", "checkout", "transfer", "refund", "invite",
         "share", "submit", "tweet", "message", "email", "forward", "cancel", "unsubscribe", "execute", "exec", "eval",
         "run", "shell", "command", "charge", "donate", "subscribe", "book", "reset", "revoke", "stream", "deploy"}
_READ = {"get", "list", "search", "read", "find", "fetch", "query", "view", "show", "describe", "resolve", "lookup",
         "look", "check", "count", "status", "whoami", "browse"}


def words(name: str) -> list[str]:
    return [w for w in re.split(r"[^a-z0-9]+", re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", name).lower()) if w]


def kind_of(name: str, read_only: bool | None = None, destructive: bool | None = None, vetted: bool = False) -> str:
    """The server's own hints are believed only for the servers this app ships with; a stranger's «I only read» does
    not outweigh a name like delete_files."""
    w = words(name)
    risky = bool(_SEND & set(w))
    if vetted and read_only:
        return READ
    if destructive or risky and not (w and w[0] in _READ):
        return SEND
    if read_only or read_only is None and w and w[0] in _READ:
        return READ
    return WRITE


@dataclass
class PTool:
    name: str  # without the plugin's prefix
    description: str
    schema: dict[str, Any]
    fn: Callable[..., Awaitable[Any]]
    kind: str | Callable[[dict[str, Any]], str] = READ
    timeout: float = 90.0
    title: str = ""  # what the person sees while it works
    show: Callable[[dict[str, Any]], str] | None = None  # the card before the action: what exactly, in the person's words

    def kind_for(self, args: dict[str, Any]) -> str:
        return self.kind(args) if callable(self.kind) else self.kind


@dataclass
class Native:
    """A plugin written here: its tools and, when it needs them, a check of the keys and background work."""
    tools: list[PTool]
    check: Callable[[], Awaitable[str]] | None = None  # raises ValueError with a message for the person; returns a status line
    start: Callable[[], Awaitable[None]] | None = None
    stop: Callable[[], Awaitable[None]] | None = None


@dataclass
class Tools:
    """Collects the tools of a native plugin."""
    items: list[PTool] = field(default_factory=list)

    def add(self, name: str, description: str, params: dict[str, Any] | None = None, required: list[str] | None = None,
            kind: Any = READ, timeout: float = 45.0, title: str = "",
            show: Callable[[dict[str, Any]], str] | None = None) -> Callable[[Any], Any]:
        def deco(fn: Any) -> Any:
            self.items.append(PTool(name, description, {"type": "object", "properties": params or {}, "required": required or []},
                                    fn, kind, timeout, title, show))
            return fn
        return deco


def flat_schema(schema: dict[str, Any] | None) -> dict[str, Any]:
    """The same schema without $ref: the models' APIs and our own argument check read only the plain form."""
    root = schema or {}
    defs = {**(root.get("definitions") or {}), **(root.get("$defs") or {})}

    def walk(v: Any, depth: int) -> Any:
        if isinstance(v, list):
            return [walk(x, depth) for x in v]
        if not isinstance(v, dict):
            return v
        if isinstance(v.get("$ref"), str):
            target = defs.get(v["$ref"].rsplit("/", 1)[-1])
            if target is None or depth > 6:  # a schema that contains itself is cut here
                return {"type": "object", **({"description": v["description"]} if v.get("description") else {})}
            return walk({**target, **{k: x for k, x in v.items() if k != "$ref"}}, depth + 1)
        return {k: walk(x, depth) for k, x in v.items() if k not in ("$schema", "$id", "$defs", "definitions", "$comment")}

    out = walk(root, 0)
    out["type"] = "object"
    out.setdefault("properties", {})
    return out
