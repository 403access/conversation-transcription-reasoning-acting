"""Runtime: per-session audio pipeline, reasoning and WebSocket fan-out."""

from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Any

import numpy as np
from starlette.websockets import WebSocket

from ctra.actions import ActionExecutor
from ctra.asr.base import Transcriber
from ctra.audio.segmenter import EnergySegmenter, Segment
from ctra.config import Settings
from ctra.engines import (
    EngineStatus,
    fallback_reasoner,
    fallback_transcriber,
    make_reasoner,
    make_transcriber,
)
from ctra.llm.base import Reasoner
from ctra.llm.parse import split_actions
from ctra.schemas import SessionSettings
from ctra.store import Store, new_id

log = logging.getLogger(__name__)


class Connection:
    """One dashboard/audio socket with a serialized send path."""

    def __init__(self, websocket: WebSocket) -> None:
        self.websocket = websocket
        self._send_lock = asyncio.Lock()

    async def send(self, payload: dict[str, Any]) -> None:
        async with self._send_lock:
            await self.websocket.send_json(payload)


class SessionRuntime:
    def __init__(
        self,
        session: dict[str, Any],
        store: Store,
        core_settings: Settings,
        engines: EngineStatus,
    ) -> None:
        self.session_id: str = session["id"]
        self.store = store
        self.core_settings = core_settings
        self.engines = engines
        self.settings = SessionSettings(**session["settings"])
        self.connections: set[Connection] = set()
        self.executor = ActionExecutor(store)

        self.segmenter = EnergySegmenter(
            sample_rate=16_000,
            threshold=core_settings.vad_threshold,
            silence_ms=core_settings.silence_ms,
            max_utterance_ms=core_settings.max_utterance_ms,
        )
        self._runtime_notes: list[str] = []
        self._utterances_since_reason = 0
        self.transcriber: Transcriber = self._build_transcriber()
        self.reasoner: Reasoner = self._build_reasoner()

        self.audio_queue: asyncio.Queue[Segment | None] = asyncio.Queue(maxsize=32)
        self.status = "idle"
        self._asr_task: asyncio.Task[None] | None = None
        self._reason_task: asyncio.Task[None] | None = None
        self._reason_lock = asyncio.Lock()
        self._closed = False
        self._last_level_at = 0.0

    # --- lifecycle ----------------------------------------------------
    def _build_transcriber(self) -> Transcriber:
        wanted = self.settings.asr_engine
        if wanted == "mock":
            return fallback_transcriber()
        if self.engines.asr_engine == "faster-whisper":
            return make_transcriber(self.settings.asr_model)
        if wanted == "faster-whisper":
            self._runtime_notes.append(
                "faster-whisper requested by this profile but unavailable; using mock ASR"
            )
        return fallback_transcriber()

    def _build_reasoner(self) -> Reasoner:
        if not self.settings.reasoning_enabled:
            return fallback_reasoner()
        wanted = self.settings.llm_engine
        if wanted == "mock":
            return fallback_reasoner()
        if self.engines.llm_engine == "ollama":
            return make_reasoner(
                self.settings.llm_model,
                self.core_settings.ollama_url,
                self.core_settings.llm_num_ctx,
            )
        if wanted == "ollama":
            self._runtime_notes.append(
                "Ollama requested by this profile but unreachable; using mock reasoning"
            )
        return fallback_reasoner()

    def engine_info(self) -> dict[str, Any]:
        """Effective engines for this session, not just process defaults."""
        asr_engine = self.transcriber.engine
        if self.settings.reasoning_enabled:
            llm_engine = self.reasoner.engine
            llm_model = self.reasoner.model
        else:
            llm_engine = "off"
            llm_model = "—"
        return {
            "asr": {
                "engine": asr_engine,
                "model": self.transcriber.model,
                "local": True,
                "mock": asr_engine == "mock",
            },
            "llm": {
                "engine": llm_engine,
                "model": llm_model,
                "local": True,
                "mock": llm_engine == "mock",
            },
            "notes": [*self.engines.notes, *self._runtime_notes],
            "ollama_models": list(self.engines.ollama_models),
        }

    async def start(self) -> None:
        if self._asr_task is None:
            self._asr_task = asyncio.create_task(self._asr_worker(), name=f"asr-{self.session_id}")

    async def shutdown(self) -> None:
        self._closed = True
        if self._reason_task and not self._reason_task.done():
            self._reason_task.cancel()
        await self.audio_queue.put(None)
        if self._asr_task:
            with _suppress():
                await self._asr_task
        with _suppress():
            await self.transcriber.close()
        with _suppress():
            await self.reasoner.close()
        self.store.update_session(self.session_id, status="idle")

    async def connect(self, websocket: WebSocket) -> Connection:
        await websocket.accept()
        connection = Connection(websocket)
        self.connections.add(connection)
        await self.start()
        self.status = "listening"
        self.store.update_session(self.session_id, status="listening")
        await connection.send({"type": "session.snapshot", **self.store.snapshot(self.session_id)})
        await connection.send(
            {
                "type": "session.state",
                "status": self.status,
                "engines": self.engine_info(),
                "settings": self.settings.model_dump(),
            }
        )
        await self.broadcast({"type": "presence", "clients": len(self.connections)})
        return connection

    async def disconnect(self, connection: Connection) -> None:
        self.connections.discard(connection)
        if not self.connections:
            self.status = "idle"
            self.store.update_session(self.session_id, status="idle")
            segment = self.segmenter.flush()
            if segment is not None:
                await self._queue_segment(segment)
        await self.broadcast({"type": "presence", "clients": len(self.connections)})

    async def broadcast(self, payload: dict[str, Any]) -> None:
        if not self.connections:
            return
        stale: list[Connection] = []
        for connection in list(self.connections):
            try:
                await connection.send(payload)
            except Exception:  # noqa: BLE001 - socket is gone
                stale.append(connection)
        for connection in stale:
            self.connections.discard(connection)

    # --- inbound ------------------------------------------------------
    async def handle_audio(self, data: bytes) -> None:
        if len(data) < 2:
            return
        if len(data) % 2:
            data = data[:-1]
        pcm = np.frombuffer(data, dtype=np.int16)
        segments = self.segmenter.push(pcm)

        now = time.monotonic()
        if now - self._last_level_at >= 0.2:
            self._last_level_at = now
            await self.broadcast(
                {
                    "type": "audio.level",
                    "rms": round(self.segmenter.last_rms, 4),
                    "speaking": self.segmenter.speaking,
                }
            )

        for segment in segments:
            await self._queue_segment(segment)

    async def _queue_segment(self, segment: Segment) -> None:
        try:
            self.audio_queue.put_nowait(segment)
        except asyncio.QueueFull:
            # Keep the freshest audio rather than stalling the socket.
            with _suppress():
                self.audio_queue.get_nowait()
            with _suppress():
                self.audio_queue.put_nowait(segment)
            await self.broadcast(
                {
                    "type": "warning",
                    "message": "Audio backlog; dropped the oldest utterance segment.",
                }
            )

    async def handle_control(self, message: dict[str, Any]) -> None:
        kind = message.get("type")
        if kind == "control.ping":
            await self.broadcast({"type": "pong", "ts": time.time()})
            return
        if kind == "control.reason":
            prompt = message.get("prompt")
            asyncio.create_task(self.reason_now(prompt=prompt), name=f"reason-{self.session_id}")
            return
        if kind == "control.update_settings":
            raw = message.get("settings") or {}
            try:
                updated = SessionSettings(**{**self.settings.model_dump(), **raw})
            except Exception as exc:  # noqa: BLE001
                await self.broadcast({"type": "error", "message": f"Invalid settings: {exc}"})
                return
            previous = self.settings
            self.settings = updated
            self.store.update_session(self.session_id, settings=updated.model_dump())
            if (updated.asr_engine, updated.asr_model) != (
                previous.asr_engine,
                previous.asr_model,
            ):
                await self._swap_transcriber()
            if (
                updated.llm_engine,
                updated.llm_model,
                updated.reasoning_enabled,
            ) != (
                previous.llm_engine,
                previous.llm_model,
                previous.reasoning_enabled,
            ):
                await self._swap_reasoner()
            await self.broadcast(
                {
                    "type": "session.settings",
                    "settings": updated.model_dump(),
                    "engines": self.engine_info(),
                }
            )
            return
        await self.broadcast({"type": "warning", "message": f"Unknown control message: {kind}"})

    # --- engines ------------------------------------------------------
    async def _swap_transcriber(self) -> None:
        old = self.transcriber
        self.transcriber = self._build_transcriber()
        with _suppress():
            await old.close()
        await self.broadcast({"type": "asr.status", **self.engine_info()["asr"], "degraded": False})

    async def _swap_reasoner(self) -> None:
        old = self.reasoner
        self.reasoner = self._build_reasoner()
        with _suppress():
            await old.close()
        await self.broadcast({"type": "llm.status", **self.engine_info()["llm"], "degraded": False})

    async def _degrade_asr(self, exc: Exception) -> None:
        log.exception("ASR failed, falling back to mock: %s", exc)
        old = self.transcriber
        self.transcriber = fallback_transcriber()
        self._runtime_notes.append(f"ASR failed; using mock transcription ({exc})")
        with _suppress():
            await old.close()
        await self.broadcast(
            {
                "type": "asr.status",
                **self.engine_info()["asr"],
                "degraded": True,
                "reason": str(exc),
            }
        )
        await self.broadcast(
            {
                "type": "error",
                "message": (
                    f"Speech-to-text failed ({exc}). Switched this session to mock transcription."
                ),
            }
        )

    async def _degrade_reasoner(self, exc: Exception) -> None:
        log.exception("Reasoning failed, falling back to mock: %s", exc)
        old = self.reasoner
        self.reasoner = fallback_reasoner()
        self._runtime_notes.append(f"Reasoning failed; using mock reasoning ({exc})")
        with _suppress():
            await old.close()
        await self.broadcast(
            {
                "type": "llm.status",
                **self.engine_info()["llm"],
                "degraded": True,
                "reason": str(exc),
            }
        )

    # --- ASR loop -----------------------------------------------------
    async def _asr_worker(self) -> None:
        while True:
            segment = await self.audio_queue.get()
            if segment is None:
                return
            started = time.perf_counter()
            try:
                result = await self.transcriber.transcribe(
                    segment.pcm, self.segmenter.sample_rate, self.settings.asr_language
                )
            except Exception as exc:  # noqa: BLE001
                await self._degrade_asr(exc)
                continue
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            text = result.text.strip()
            if not text:
                continue
            utterance = self.store.add_utterance(
                self.session_id,
                text,
                segment.start_ms,
                segment.end_ms,
                result.language,
                latency_ms=elapsed_ms,
            )
            await self.broadcast({"type": "utterance.final", "utterance": utterance})
            if self.settings.reasoning_enabled and self.settings.auto_reason:
                self._utterances_since_reason += 1
                if self._utterances_since_reason >= self.settings.reason_every:
                    self._utterances_since_reason = 0
                    self._schedule_reason(trigger=utterance["id"])

    # --- reasoning ----------------------------------------------------
    def _schedule_reason(self, trigger: str | None) -> None:
        if self._reason_task and not self._reason_task.done():
            self._reason_task.cancel()
        self._reason_task = asyncio.create_task(
            self._debounced_reason(trigger), name=f"reason-{self.session_id}"
        )

    async def _debounced_reason(self, trigger: str | None) -> None:
        with _suppress():
            await asyncio.sleep(self.settings.reason_debounce_ms / 1000)
        await self.reason_now(trigger=trigger)

    async def reason_now(self, *, trigger: str | None = None, prompt: str | None = None) -> None:
        if not self.settings.reasoning_enabled:
            await self.broadcast(
                {
                    "type": "warning",
                    "message": "Reasoning is disabled for this session profile.",
                }
            )
            return
        async with self._reason_lock:
            self._utterances_since_reason = 0
            utterances = self.store.list_utterances(
                self.session_id, limit=self.settings.context_utterances
            )
            if not utterances and not prompt:
                await self.broadcast(
                    {"type": "warning", "message": "Nothing to reason about yet; speak first."}
                )
                return

            reasoning_id = new_id("r_")
            started = time.perf_counter()
            await self.broadcast(
                {
                    "type": "reasoning.start",
                    "id": reasoning_id,
                    "trigger": trigger,
                    "engine": self.reasoner.engine,
                    "model": self.reasoner.model,
                }
            )

            transcript = "\n".join(
                f"[{utterance['start_ms'] / 1000:.1f}s] {utterance['text']}"
                for utterance in utterances
            )
            language = self._response_language(utterances)
            user_content = (
                f"Live transcript (oldest first):\n{transcript}\n\n"
                f"Response language: {language}\n\n"
            )
            if prompt:
                user_content += f"Operator question: {prompt}\n\n"
            user_content += "What matters now, and what should happen next?"
            messages = [
                {"role": "system", "content": self.settings.system_prompt},
                {"role": "user", "content": user_content},
            ]

            chunks: list[str] = []
            try:
                async for delta in self.reasoner.stream_chat(messages):
                    chunks.append(delta)
                    await self.broadcast(
                        {"type": "reasoning.delta", "id": reasoning_id, "text": delta}
                    )
            except Exception as exc:  # noqa: BLE001
                await self._degrade_reasoner(exc)
                await self.broadcast(
                    {
                        "type": "reasoning.failed",
                        "id": reasoning_id,
                        "message": f"Reasoning failed: {exc}",
                    }
                )
                return

            raw = "".join(chunks)
            text, proposed = split_actions(raw)
            text = text or "(action only)"
            latency_ms = int((time.perf_counter() - started) * 1000)
            record = self.store.add_reasoning(
                self.session_id,
                text,
                self.reasoner.engine,
                self.reasoner.model,
                latency_ms,
                trigger=trigger,
                prompt=prompt,
                reasoning_id=reasoning_id,
            )
            await self.broadcast(
                {
                    "type": "reasoning.final",
                    "reasoning": record,
                    "pending_actions": len(proposed),
                }
            )
            for proposed_action in proposed[:4]:
                await self._execute_action(proposed_action, reasoning_id=record["id"])

    def _response_language(self, utterances: list[dict[str, Any]]) -> str:
        """Prefer the explicit session language, then what ASR detected."""
        if self.settings.asr_language:
            return self.settings.asr_language
        for utterance in reversed(utterances):
            language = utterance.get("language")
            if language:
                return str(language)
        return "en"

    async def _execute_action(self, proposed: dict[str, Any], *, reasoning_id: str) -> None:
        action_type = str(proposed.get("type", ""))
        raw_payload = proposed.get("payload")
        payload = raw_payload if isinstance(raw_payload, dict) else {}
        action = self.store.add_action(
            self.session_id, action_type, payload, reasoning_id=reasoning_id
        )
        await self.broadcast({"type": "action.proposed", "action": action})

        result = self.executor.execute(self.session_id, action["id"], action_type, payload)
        updated = self.store.update_action(action["id"], result.status, result.result)
        await self.broadcast(
            {
                "type": "action.executed",
                "action": updated,
                "artifact": result.artifact,
            }
        )


class RuntimeHub:
    def __init__(self, store: Store, settings: Settings, engines: EngineStatus) -> None:
        self.store = store
        self.settings = settings
        self.engines = engines
        self._runtimes: dict[str, SessionRuntime] = {}

    async def get(self, session_id: str) -> SessionRuntime | None:
        runtime = self._runtimes.get(session_id)
        if runtime is not None:
            return runtime
        session = self.store.get_session(session_id)
        if session is None:
            return None
        runtime = SessionRuntime(session, self.store, self.settings, self.engines)
        self._runtimes[session_id] = runtime
        await runtime.start()
        return runtime

    async def close(self, session_id: str) -> None:
        runtime = self._runtimes.pop(session_id, None)
        if runtime is not None:
            await runtime.shutdown()

    async def close_all(self) -> None:
        for session_id in list(self._runtimes):
            await self.close(session_id)


class _suppress:
    """Minimal async/sync context manager to swallow cleanup errors."""

    def __enter__(self) -> None:
        return None

    def __exit__(
        self, exc_type: type[BaseException] | None, exc: BaseException | None, tb: object
    ) -> bool:
        return exc_type is not None and issubclass(exc_type, (Exception, asyncio.CancelledError))

    async def __aenter__(self) -> None:
        return None

    async def __aexit__(
        self, exc_type: type[BaseException] | None, exc: BaseException | None, tb: object
    ) -> bool:
        return exc_type is not None and issubclass(exc_type, (Exception, asyncio.CancelledError))


def parse_control(raw: str) -> dict[str, Any] | None:
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None
