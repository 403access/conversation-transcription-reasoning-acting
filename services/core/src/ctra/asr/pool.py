from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ctra.asr.base import Transcriber, Transcript

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class AsrSpec:
    """Everything that affects the identity and memory of an ASR instance."""

    engine: str
    model: str
    model_dir: Path | None = None
    num_threads: int = 4
    device: str = "auto"
    compute_type: str = "auto"
    apple_bin: Path | None = None

    def key(self) -> tuple[str, str, str, int, str, str, str]:
        return (
            self.engine,
            self.model,
            str(self.model_dir or ""),
            self.num_threads,
            self.device,
            self.compute_type,
            str(self.apple_bin or ""),
        )

    def label(self) -> str:
        return f"{self.engine}/{self.model} on {self.device} ({self.compute_type})"


class SharedTranscriber:
    """A transcriber shared by sessions, with one decode at a time by default.

    CTranslate2 and ONNX Runtime instances are not guaranteed to be safe for
    arbitrary concurrent calls. The pool serialises decodes per model; sessions
    still interleave at the audio and reasoning layers.
    """

    def __init__(self, inner: Transcriber, concurrency: int) -> None:
        self._inner = inner
        self._semaphore = asyncio.Semaphore(max(1, concurrency))
        self._waiting = 0

    @property
    def engine(self) -> str:
        return self._inner.engine

    @property
    def model(self) -> str:
        return self._inner.model

    @property
    def device(self) -> str:
        return getattr(self._inner, "device", "auto")

    @property
    def compute_type(self) -> str:
        return getattr(self._inner, "compute_type", "auto")

    @property
    def waiting(self) -> int:
        return self._waiting

    async def transcribe(self, *args: Any, **kwargs: Any):
        started = time.perf_counter()
        self._waiting += 1
        acquired = False
        try:
            async with self._semaphore:
                acquired = True
                self._waiting -= 1
                wait_ms = int((time.perf_counter() - started) * 1000)
                result = await self._inner.transcribe(*args, **kwargs)
        finally:
            if not acquired:
                self._waiting -= 1
        if isinstance(result, Transcript):
            result.wait_ms = wait_ms
        return result

    async def close(self) -> None:
        # The pool owns the underlying instance; a lease closure is not a
        # model closure.
        return None


@dataclass
class _Entry:
    spec: AsrSpec
    inner: Transcriber
    shared: SharedTranscriber
    refcount: int = 0
    last_used: float = field(default_factory=time.monotonic)
    loads: int = 1
    acquires: int = 0


class ModelLease:
    """One session's reference to a pooled model."""

    def __init__(self, transcriber: Transcriber, key: tuple, pool: ModelPool) -> None:
        self.transcriber = transcriber
        self.key = key
        self.pool = pool
        self.released = False

    async def release(self) -> None:
        if self.released:
            return
        self.released = True
        await self.pool.release(self.key)


class ModelPool:
    """Reference-counted ASR models with idle eviction.

    The factory is deliberately synchronous: faster-whisper and sherpa-onnx
    load their weights lazily on the first transcription, so acquiring a model
    does not block the event loop. A failed first transcription is handled by
    the session, which releases its lease; the pool then unloads at the next
    eviction.
    """

    def __init__(
        self,
        factory: Callable[[AsrSpec], Transcriber],
        *,
        concurrency: int = 1,
        idle_seconds: float = 300.0,
    ) -> None:
        self._factory = factory
        self.concurrency = max(1, int(concurrency))
        self.idle_seconds = max(0.0, float(idle_seconds))
        self._entries: dict[tuple, _Entry] = {}
        self._lock = asyncio.Lock()

    async def acquire(self, spec: AsrSpec) -> ModelLease:
        key = spec.key()
        async with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                inner = self._factory(spec)
                entry = _Entry(
                    spec=spec,
                    inner=inner,
                    shared=SharedTranscriber(inner, self.concurrency),
                )
                self._entries[key] = entry
                log.info("model pool: created %s", spec.label())
            entry.refcount += 1
            entry.acquires += 1
            entry.last_used = time.monotonic()
            return ModelLease(entry.shared, key, self)

    async def release(self, key: tuple) -> None:
        async with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return
            entry.refcount = max(0, entry.refcount - 1)
            entry.last_used = time.monotonic()

    async def evict_idle(self, *, now: float | None = None, ttl: float | None = None) -> int:
        current = time.monotonic() if now is None else now
        limit = self.idle_seconds if ttl is None else max(0.0, float(ttl))
        async with self._lock:
            stale = [
                entry
                for entry in self._entries.values()
                if entry.refcount == 0 and current - entry.last_used >= limit
            ]
            for entry in stale:
                self._entries.pop(entry.spec.key(), None)
        for entry in stale:
            try:
                await entry.inner.close()
            except Exception:  # noqa: BLE001 - eviction must not break others
                log.exception("model pool: close failed for %s", entry.spec.label())
            log.info("model pool: evicted %s", entry.spec.label())
        return len(stale)

    async def close_all(self) -> None:
        async with self._lock:
            entries = list(self._entries.values())
            self._entries.clear()
        for entry in entries:
            try:
                await entry.inner.close()
            except Exception:  # noqa: BLE001
                log.exception("model pool: close failed for %s", entry.spec.label())

    def stats(self) -> list[dict[str, Any]]:
        now = time.monotonic()
        return [
            {
                "key": list(entry.spec.key()),
                "engine": entry.spec.engine,
                "model": entry.spec.model,
                "device": entry.spec.device,
                "compute_type": entry.spec.compute_type,
                "refcount": entry.refcount,
                "waiting": entry.shared.waiting,
                "loads": entry.loads,
                "acquires": entry.acquires,
                "idle_s": round(now - entry.last_used, 3),
            }
            for entry in self._entries.values()
        ]

    def __len__(self) -> int:
        return len(self._entries)
