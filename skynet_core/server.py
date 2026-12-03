"""Local HTTP API for the future desktop UI (Tauri) and other clients. Listens on 127.0.0.1 only.

    python -m skynet_core.server        ->  http://127.0.0.1:8770/docs
"""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel

from . import __version__
from .config import Config
from .control import CONTROL
from .llm import ChatModel
from .session import open_agent
from .tools.base import SENSITIVE_PREFIX

PORT = 8770


class ChatIn(BaseModel):
    message: str
    # In "ask" mode, actions that need a yes run only when the client sends allow_actions=true.
    allow_actions: bool = False
    # Payments, bookings and messages to other people need this separate yes as well.
    allow_sensitive: bool = False


class ChatOut(BaseModel):
    answer: str
    plan: list[str]
    actions: list[dict[str, Any]]
    attempts: int
    verified: bool
    denied: list[str]  # actions that were blocked waiting for permission


def create_app(cfg: Config | None = None, llm: ChatModel | None = None) -> FastAPI:
    cfg = cfg or Config.load()
    state: dict[str, Any] = {"allow": False, "sensitive": False, "denied": []}
    lock = asyncio.Lock()

    async def confirm(description: str) -> bool:
        ok = state["sensitive"] if description.startswith(SENSITIVE_PREFIX) else state["allow"]
        if not ok:
            state["denied"].append(description)
        return ok

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async with open_agent(cfg, confirm=confirm, llm=llm, channel="api") as (agent, _mcp):
            app.state.agent = agent
            yield

    app = FastAPI(title="Skynet core", version=__version__, lifespan=lifespan)

    @app.get("/health")
    async def health() -> dict[str, Any]:
        agent = app.state.agent
        return {"ok": True, "version": __version__, "model": cfg.model, "autonomy": agent.tools.autonomy,
                "tools": list(agent.tools.tools)}

    @app.post("/chat", response_model=ChatOut)
    async def chat(body: ChatIn) -> ChatOut:
        async with lock:  # one task at a time: the agent owns the PC
            state["allow"], state["sensitive"], state["denied"] = body.allow_actions, body.allow_sensitive, []
            r = await app.state.agent.run(body.message)
            return ChatOut(answer=r.answer, plan=r.plan, actions=r.actions, attempts=r.attempts,
                           verified=r.verified, denied=list(state["denied"]))

    @app.post("/stop")
    async def stop_agent() -> dict[str, Any]:
        """Stop button: no new actions until the next request. Works while /chat is still running."""
        CONTROL.stop()
        return CONTROL.state()

    @app.get("/state")
    async def control_state() -> dict[str, Any]:
        """For the UI bar "Агент керує ПК": {"controlling": bool, "stopped": bool}."""
        return CONTROL.state()

    @app.post("/reset")
    async def reset() -> dict[str, bool]:
        app.state.agent.reset()
        return {"ok": True}

    return app


def main() -> None:
    import uvicorn

    uvicorn.run(create_app(), host="127.0.0.1", port=PORT)


if __name__ == "__main__":
    main()
