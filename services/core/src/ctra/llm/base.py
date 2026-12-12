from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any, Protocol


class Reasoner(Protocol):
    engine: str
    model: str

    async def stream_chat(self, messages: list[dict[str, Any]]) -> AsyncIterator[str]: ...

    async def close(self) -> None: ...
