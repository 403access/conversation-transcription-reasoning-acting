from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import asdict, dataclass
from typing import Any, Protocol


@dataclass
class TokenUsage:
    """Token counts and engine timings for one generation."""

    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    total_tokens: int | None = None
    # Ollama reports these as nanoseconds; the client normalizes them to ms.
    load_ms: int | None = None
    prompt_eval_ms: int | None = None
    eval_ms: int | None = None
    total_ms: int | None = None

    def to_dict(self) -> dict[str, int | None]:
        return asdict(self)


class Reasoner(Protocol):
    engine: str
    model: str
    last_usage: TokenUsage | None

    async def stream_chat(self, messages: list[dict[str, Any]]) -> AsyncIterator[str]: ...

    async def close(self) -> None: ...
