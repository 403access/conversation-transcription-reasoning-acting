from __future__ import annotations

import json
import logging
from collections.abc import AsyncIterator
from typing import Any

import httpx

log = logging.getLogger(__name__)


class OllamaReasoner:
    """Streaming Ollama chat client (local HTTP API)."""

    engine = "ollama"

    def __init__(
        self,
        model: str,
        base_url: str = "http://127.0.0.1:11434",
        num_ctx: int = 4096,
    ) -> None:
        self.model = model
        self.num_ctx = num_ctx
        self._client = httpx.AsyncClient(
            base_url=base_url.rstrip("/"),
            timeout=httpx.Timeout(connect=3.0, read=None, write=15.0, pool=5.0),
        )

    async def stream_chat(self, messages: list[dict[str, Any]]) -> AsyncIterator[str]:
        payload = {
            "model": self.model,
            "messages": messages,
            "stream": True,
            "options": {
                "temperature": 0.3,
                "num_predict": 320,
                # Keep Ollama's KV cache small. Its default (131k) allocates
                # ~17 GB for a 3B model; 4096 tokens needs ~2.6 GB.
                "num_ctx": self.num_ctx,
            },
        }
        async with self._client.stream("POST", "/api/chat", json=payload) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.strip():
                    continue
                data = json.loads(line)
                if data.get("error"):
                    raise RuntimeError(str(data["error"]))
                chunk = (data.get("message") or {}).get("content", "")
                if chunk:
                    yield chunk
                if data.get("done"):
                    break

    async def close(self) -> None:
        await self._client.aclose()


async def list_models(base_url: str, timeout: float = 1.5) -> list[str]:
    try:
        async with httpx.AsyncClient(base_url=base_url.rstrip("/"), timeout=timeout) as client:
            response = await client.get("/api/tags")
            response.raise_for_status()
            data = response.json()
            return sorted(
                model.get("name", "") for model in data.get("models", []) if model.get("name")
            )
    except (httpx.HTTPError, ValueError):
        return []
