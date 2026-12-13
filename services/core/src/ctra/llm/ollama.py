from __future__ import annotations

import contextlib
import json
import logging
from collections.abc import AsyncIterator
from typing import Any

import httpx

from ctra.llm.base import TokenUsage

log = logging.getLogger(__name__)


def _ns_to_ms(value: Any) -> int | None:
    try:
        return int(int(value) / 1_000_000)
    except (TypeError, ValueError):
        return None


class OllamaReasoner:
    """Streaming Ollama chat client (local HTTP API)."""

    engine = "ollama"

    def __init__(
        self,
        model: str,
        base_url: str = "http://127.0.0.1:11434",
        num_ctx: int = 4096,
        *,
        keep_alive: str = "30m",
        num_predict: int = 160,
    ) -> None:
        self.model = model
        self.num_ctx = num_ctx
        self.keep_alive = keep_alive
        self.num_predict = num_predict
        self.last_usage: TokenUsage | None = None
        self._client = httpx.AsyncClient(
            base_url=base_url.rstrip("/"),
            timeout=httpx.Timeout(connect=3.0, read=None, write=15.0, pool=5.0),
        )

    def _payload(self, messages: list[dict[str, Any]]) -> dict[str, Any]:
        return {
            "model": self.model,
            "messages": messages,
            "stream": True,
            # Keep one model warm between utterances instead of paying a
            # 10-12 s load on the next reasoning pass.
            "keep_alive": self.keep_alive,
            "options": {
                "temperature": 0.3,
                "num_predict": self.num_predict,
                # Keep Ollama's KV cache small. Its default (131k) allocates
                # ~17 GB for a 3B model; 4096 tokens needs ~2.6 GB.
                "num_ctx": self.num_ctx,
            },
        }

    async def stream_chat(self, messages: list[dict[str, Any]]) -> AsyncIterator[str]:
        self.last_usage = None
        payload = self._payload(messages)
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
                    prompt_tokens = data.get("prompt_eval_count")
                    completion_tokens = data.get("eval_count")
                    total_tokens = None
                    if prompt_tokens is not None or completion_tokens is not None:
                        total_tokens = int(prompt_tokens or 0) + int(completion_tokens or 0)
                    self.last_usage = TokenUsage(
                        prompt_tokens=prompt_tokens,
                        completion_tokens=completion_tokens,
                        total_tokens=total_tokens,
                        load_ms=_ns_to_ms(data.get("load_duration")),
                        prompt_eval_ms=_ns_to_ms(data.get("prompt_eval_duration")),
                        eval_ms=_ns_to_ms(data.get("eval_duration")),
                        total_ms=_ns_to_ms(data.get("total_duration")),
                    )
                    log.info(
                        "ollama chat model=%s prompt_tokens=%s completion_tokens=%s total_ms=%s",
                        self.model,
                        prompt_tokens,
                        completion_tokens,
                        self.last_usage.total_ms,
                    )
                    break

    async def close(self) -> None:
        await self._client.aclose()


async def pull_model(base_url: str, model: str) -> AsyncIterator[dict[str, Any]]:
    """Stream progress events from Ollama while pulling a model tag."""
    timeout = httpx.Timeout(connect=3.0, read=None, write=30.0, pool=5.0)
    async with (
        httpx.AsyncClient(base_url=base_url.rstrip("/"), timeout=timeout) as client,
        client.stream("POST", "/api/pull", json={"model": model, "stream": True}) as response,
    ):
        if response.status_code >= 400:
            detail = (await response.aread()).decode(errors="replace").strip()
            with contextlib.suppress(ValueError):
                detail = str(json.loads(detail).get("error") or detail)
            raise RuntimeError(detail or f"Ollama returned {response.status_code}")
        async for line in response.aiter_lines():
            if not line.strip():
                continue
            data = json.loads(line)
            if data.get("error"):
                raise RuntimeError(str(data["error"]))
            yield data


async def show_model(base_url: str, model: str, timeout: float = 5.0) -> dict[str, Any]:
    """Best-effort metadata lookup used to pick preview input controls."""
    try:
        async with httpx.AsyncClient(base_url=base_url.rstrip("/"), timeout=timeout) as client:
            response = await client.post("/api/show", json={"model": model})
            response.raise_for_status()
            data = response.json()
            return data if isinstance(data, dict) else {}
    except (httpx.HTTPError, ValueError):
        return {}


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


async def loaded_models(
    base_url: str,
    timeout: float = 1.5,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[dict[str, Any]]:
    """Return the models Ollama currently holds in memory (``/api/ps``)."""
    try:
        async with httpx.AsyncClient(
            base_url=base_url.rstrip("/"),
            timeout=timeout,
            transport=transport,
        ) as client:
            response = await client.get("/api/ps")
            response.raise_for_status()
            data = response.json()
    except (httpx.HTTPError, ValueError):
        return []

    loaded: list[dict[str, Any]] = []
    for item in data.get("models", []) if isinstance(data, dict) else []:
        if not isinstance(item, dict):
            continue
        details = item.get("details") or {}
        loaded.append(
            {
                "name": item.get("name") or item.get("model"),
                "size": item.get("size"),
                "size_vram": item.get("size_vram"),
                "expires_at": item.get("expires_at"),
                "context_length": details.get("context_length"),
                "parameter_size": details.get("parameter_size"),
                "quantization_level": details.get("quantization_level"),
            }
        )
    return loaded

