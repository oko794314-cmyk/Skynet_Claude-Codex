"""Search in the official MCP registry (registry.modelcontextprotocol.io): thousands of servers anybody can publish.
Nothing there is checked by us, so an entry only becomes a plugin after the person sees who made it and what will run."""

from __future__ import annotations

import re
from typing import Any

import httpx

URL = "https://registry.modelcontextprotocol.io/v0.1/servers"
RUNNERS = {"npm": ("npx", ["-y"]), "pypi": ("uvx", [])}


def _field(raw: dict[str, Any], name: str) -> dict[str, Any]:
    return {"name": name, "label": str(raw.get("description") or name)[:160], "secret": bool(raw.get("isSecret")),
            "optional": not raw.get("isRequired"), "default": str(raw.get("default") or "")}


def _value(raw: dict[str, Any], name: str, fields: list[dict[str, Any]]) -> str:
    """A fixed value, or ${NAME} that the person fills in."""
    if raw.get("value") and "{" not in str(raw["value"]):
        return str(raw["value"])
    if raw.get("value"):  # «Bearer {token}»: its parts are described in `variables`
        def part(m: re.Match[str]) -> str:
            v = (raw.get("variables") or {}).get(m.group(1)) or {**raw, "description": raw.get("description")}
            fields.append(_field({**v, "isRequired": True}, m.group(1)))
            return "${" + m.group(1) + "}"
        return re.sub(r"\{([A-Za-z0-9_.-]+)\}", part, str(raw["value"]))
    fields.append(_field(raw, name))
    return "${" + name + "}"


def _args(items: list[dict[str, Any]], fields: list[dict[str, Any]]) -> list[str]:
    out = []
    for i, a in enumerate(items or []):
        name = str(a.get("name") or a.get("valueHint") or f"arg{i + 1}")
        asked = not a.get("value")
        if asked and not a.get("isRequired") and not a.get("default"):
            continue  # an optional switch nobody asked for
        flag = a.get("type") == "named"
        if flag:
            out.append(str(a["name"]))
            if asked and a.get("format") == "boolean":
                continue
        out.append(str(a["default"]) if asked and a.get("default") else _value(a, re.sub(r"\W+", "_", name).strip("_") or "arg", fields))
    return out


def as_plugin(s: dict[str, Any]) -> dict[str, Any] | None:
    """A registry entry in the form of our plugin.json, or None when this app cannot run it (docker images, bundles)."""
    name = str(s.get("name") or "")
    title = str(s.get("title") or name.split("/")[-1])[:60]
    fields: list[dict[str, Any]] = []
    mcp: dict[str, Any] | None = None
    for r in s.get("remotes") or []:
        if r.get("type") in ("streamable-http", "sse") and str(r.get("url", "")).startswith("https://"):
            url = re.sub(r"\{([A-Za-z0-9_-]+)\}", lambda m: "${" + m.group(1) + "}", r["url"])
            for k in re.findall(r"\$\{([^}]+)\}", url):
                fields.append(_field({**((r.get("variables") or {}).get(k) or {}), "isRequired": True}, k))
            mcp = {"url": url, "transport": "sse" if r["type"] == "sse" else "http",
                   "headers": {h["name"]: _value(h, re.sub(r"\W+", "_", h["name"]), fields) for h in r.get("headers") or []
                               if h.get("isRequired") or h.get("value") or h.get("isSecret")}}
            if not mcp["headers"]:
                mcp["auth"] = "oauth"  # used only if the server really asks to sign in
            break
    if mcp is None:
        for p in s.get("packages") or []:
            if p.get("registryType") in RUNNERS and (p.get("transport") or {}).get("type", "stdio") == "stdio":
                runner, first = RUNNERS[p["registryType"]]
                ver = str(p.get("version") or "")
                pkg = p["identifier"] + (("@" if runner == "npx" else "==") + ver if re.fullmatch(r"\d[\w.+-]*", ver) else "")
                mcp = {"command": runner, "args": [*first, pkg, *_args(p.get("packageArguments") or [], fields)],
                       "env": {e["name"]: _value(e, e["name"], fields) for e in p.get("environmentVariables") or []
                               if e.get("isRequired") or e.get("isSecret") or e.get("value")}}
                break
    if mcp is None:
        return None
    seen: dict[str, dict[str, Any]] = {f["name"]: f for f in fields}
    pid = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[-40:].strip("-")
    return {"id": pid, "name": title, "description": str(s.get("description") or "")[:200], "version": str(s.get("version") or "1"),
            "source": name, "site": str((s.get("repository") or {}).get("url") or s.get("websiteUrl") or ""),
            "apps": [title.lower()], "permissions": ["web"], "secrets": list(seen.values()), "mcp": mcp}


async def search(query: str, limit: int = 12, transport: Any = None) -> list[dict[str, Any]]:
    async with httpx.AsyncClient(timeout=12, transport=transport) as http:
        r = await http.get(URL, params={"search": query.strip()[:80], "limit": 60, "version": "latest"})
        r.raise_for_status()
        rows = r.json().get("servers") or []
    out: list[dict[str, Any]] = []
    for row in rows:
        try:
            if (p := as_plugin(row.get("server") or {})) is not None:
                out.append(p)
        except (KeyError, TypeError, AttributeError):
            continue  # one odd entry must not hide the rest
    low = query.lower()
    out.sort(key=lambda p: (_official(p["source"], low), p["name"].lower() != low, len(p["name"])))
    return out[:limit]


def _official(source: str, query: str) -> int:
    """com.notion/mcp for «notion»: the publisher proved the domain, so it goes above look-alikes."""
    owner = source.split("/")[0].split(".")
    return 0 if owner[0] not in ("io", "ai", "app") and query.replace(" ", "") in owner[1:2] or owner[:2] == ["app", query] else 1
