"""Small shared types for the scenario engine (ported from the Skynet5 backend)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass
class ToolResult:
    ok: bool
    content: str  # text of the result
    data: dict[str, Any] | None = None


class AppError(Exception):
    status = 400

    def __init__(self, message: str, **details: object) -> None:
        super().__init__(message)
        self.message = message
        self.details = details


class NotFound(AppError):
    status = 404
