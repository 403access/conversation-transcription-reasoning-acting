"""Runtime: per-session audio pipeline, reasoning and WebSocket fan-out."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import re
import sqlite3
import time
from dataclasses import dataclass, field
from typing import Any

import numpy as np
from starlette.websockets import WebSocket

from ctra.actions import ActionExecutor
from ctra.asr.base import Transcriber
from ctra.asr.catalog import (
    APPLE_SPEECH_MODEL,
    COHERE_ENGINE,
    COHERE_MODEL,
    SHERPA_ENGINE,
    SHERPA_MODEL,
    VOSK_ENGINE,
    VOSK_MODEL,
    engine_for_model,
)
from ctra.asr.ensemble import EnsembleTranscriber
from ctra.asr.pool import AsrSpec, ModelLease, ModelPool
from ctra.audio.segmenter import EnergySegmenter, Segment
from ctra.config import Settings
from ctra.engines import (
    MOCK_TTS_MODEL,
    EngineStatus,
    fallback_reasoner,
    fallback_speech_synthesizer,
    fallback_transcriber,
    make_reasoner,
    make_speech_synthesizer,
    make_transcriber,
)
from ctra.llm.base import Reasoner
from ctra.llm.parse import split_actions
from ctra.recordings import (
    AudioRecorder,
    RecordingLimitError,
    enforce_recording_retention,
    recording_info,
    recording_path,
)
from ctra.schemas import SessionSettings
from ctra.store import Store, new_id
from ctra.tts.base import SpeechSynthesizer, Voice, split_speech
from ctra.words import word_timings

log = logging.getLogger(__name__)

_SENTENCE_BREAK = re.compile(r"(?<=[.!?…])\s+")


@dataclass
class _SpeechStream:
    """An in-progress spoken reply fed by a streaming reasoner."""

    speech_id: str
    language: str | None
    voice: str | None
    trigger: str | None
    source: str
    queue: asyncio.Queue[str | None] = field(default_factory=asyncio.Queue)
    enqueued: list[str] = field(default_factory=list)
    final_text: str = ""


def _complete_sentences(text: str) -> tuple[list[str], str]:
    """Split off complete sentences, keeping the unfinished tail."""
    parts = _SENTENCE_BREAK.split(text)
    if len(parts) <= 1:
        return [], text
    return [part.strip() for part in parts[:-1] if part.strip()], parts[-1]


class Connection:
    """One dashboard/audio socket with a bounded, serialized send queue."""

    def __init__(self, websocket: WebSocket, max_queue: int = 64) -> None:
        self.websocket = websocket
        self._queue: asyncio.Queue[str | None] = asyncio.Queue(maxsize=max_queue)
        self.closed = False
        self._writer = asyncio.create_task(self._write_loop(), name="ctra-ws-writer")

    def send_text(self, text: str) -> None:
        if self.closed:
            return
        try:
            self._queue.put_nowait(text)
        except asyncio.QueueFull:
            # Keep the newest state rather than blocking every other client.
            with _suppress():
                self._queue.get_nowait()
            with _suppress():
                self._queue.put_nowait(text)
            log.warning("websocket send queue full; dropped the oldest event")

    async def send(self, payload: dict[str, Any]) -> None:
        self.send_text(json.dumps(payload))

    async def _write_loop(self) -> None:
        while True:
            text = await self._queue.get()
            if text is None:
                return
            try:
                await self.websocket.send_text(text)
            except Exception:  # noqa: BLE001 - socket is gone
                self.closed = True
                return

    async def close(self) -> None:
        if self.closed:
            return
        self.closed = True
        self._writer.cancel()
        with _suppress():
            await self._writer


class SessionRuntime:
    def __init__(
        self,
        session: dict[str, Any],
        store: Store,
        core_settings: Settings,
        engines: EngineStatus,
        pool: ModelPool,
    ) -> None:
        self.session_id: str = session["id"]
        self.store = store
        self.core_settings = core_settings
        self.engines = engines
        self.pool = pool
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
        self._asr_spec: AsrSpec | None = self._resolve_asr_spec()
        self._asr_specs: list[AsrSpec] = self._resolve_asr_specs()
        self.transcriber: Transcriber | None = None
        self._transcriber_lease: ModelLease | None = None
        self._transcriber_leases: list[ModelLease] = []
        self.reasoner: Reasoner = self._build_reasoner()
        self.synthesizer: SpeechSynthesizer = self._build_synthesizer()

        self.audio_queue: asyncio.Queue[Segment | None] = asyncio.Queue(maxsize=32)
        self.status = "idle"
        self._asr_task: asyncio.Task[None] | None = None
        self._stream_task: asyncio.Task[None] | None = None
        self._streaming = False
        self._reason_task: asyncio.Task[None] | None = None
        self._reason_lock = asyncio.Lock()
        self._speech_task: asyncio.Task[None] | None = None
        self._speech_lock = asyncio.Lock()
        self._speech_stream: _SpeechStream | None = None
        self._speech_generation = 0
        self._speech_current_id: str | None = None
        self._speech_state = "idle"
        self._closed = False
        self._last_level_at = 0.0
        self._last_audio_info_at = 0.0
        self._last_activity = time.monotonic()
        self._recording_warned = False
        self.dropped_segments = 0
        self.recorder: AudioRecorder | None = (
            AudioRecorder(
                recording_path(core_settings.data_dir, self.session_id),
                max_bytes=core_settings.recording_max_bytes,
            )
            if core_settings.record_audio
            else None
        )

    # --- lifecycle ----------------------------------------------------
    def _resolve_asr_spec(self) -> AsrSpec | None:
        """Resolve the configured engine to a pool key, or ``None`` for mock."""
        wanted = self.settings.asr_engine
        available = self.engines.asr_available
        if wanted == "mock":
            return None
        if wanted == "auto":
            if self.engines.asr_engine == "faster-whisper":
                return AsrSpec(
                    "faster-whisper",
                    self.settings.asr_model,
                    device=self.core_settings.asr_device,
                    compute_type=self.core_settings.asr_compute_type,
                )
            if self.engines.asr_engine == "sherpa-onnx":
                return AsrSpec(
                    "sherpa-onnx",
                    self.engines.asr_model,
                    model_dir=self.engines.asr_model_dir,
                    num_threads=self.engines.asr_num_threads,
                )
            if self.engines.asr_engine == "apple-speech":
                return AsrSpec(
                    "apple-speech",
                    self.settings.asr_language or "en-US",
                    apple_bin=self.engines.asr_apple_bin,
                )
            if self.engines.asr_engine == VOSK_ENGINE:
                return AsrSpec(
                    VOSK_ENGINE,
                    VOSK_MODEL,
                    model_dir=self.engines.asr_vosk_dir,
                )
            if self.engines.asr_engine == COHERE_ENGINE:
                return AsrSpec(
                    COHERE_ENGINE,
                    COHERE_MODEL,
                    model_dir=self.engines.asr_cohere_dir,
                    num_threads=self.engines.asr_num_threads,
                )
            return None
        if wanted == "faster-whisper":
            if "faster-whisper" in available:
                return AsrSpec(
                    "faster-whisper",
                    self.settings.asr_model,
                    device=self.core_settings.asr_device,
                    compute_type=self.core_settings.asr_compute_type,
                )
            self._runtime_notes.append(
                "faster-whisper requested by this profile but unavailable; using mock ASR"
            )
            return None
        if wanted == "sherpa-onnx":
            if "sherpa-onnx" in available:
                return AsrSpec(
                    "sherpa-onnx",
                    self.engines.asr_model,
                    model_dir=self.engines.asr_model_dir,
                    num_threads=self.engines.asr_num_threads,
                )
            self._runtime_notes.append(
                "sherpa-onnx requested by this profile but unavailable; using mock ASR"
            )
            return None
        if wanted == "apple-speech":
            if "apple-speech" in available:
                return AsrSpec(
                    "apple-speech",
                    self.settings.asr_language or "en-US",
                    apple_bin=self.engines.asr_apple_bin,
                )
            self._runtime_notes.append(
                "apple-speech requested by this profile but unavailable; using mock ASR"
            )
            return None
        if wanted == VOSK_ENGINE:
            if VOSK_ENGINE in available:
                return AsrSpec(
                    VOSK_ENGINE,
                    VOSK_MODEL,
                    model_dir=self.engines.asr_vosk_dir,
                )
            self._runtime_notes.append(
                "vosk requested by this profile but unavailable; using mock ASR"
            )
            return None
        if wanted == COHERE_ENGINE:
            if COHERE_ENGINE in available:
                return AsrSpec(
                    COHERE_ENGINE,
                    COHERE_MODEL,
                    model_dir=self.engines.asr_cohere_dir,
                    num_threads=self.engines.asr_num_threads,
                )
            self._runtime_notes.append(
                "cohere-transcribe requested by this profile but unavailable; using mock ASR"
            )
            return None
        self._runtime_notes.append(f"Unknown ASR engine '{wanted}'; using mock ASR")
        return None

    def _spec_for_model(self, model: str) -> AsrSpec | None:
        engine = engine_for_model(model)
        if engine == SHERPA_ENGINE:
            if "sherpa-onnx" not in self.engines.asr_available:
                return None
            return AsrSpec(
                engine,
                model,
                model_dir=self.engines.asr_model_dir,
                num_threads=self.engines.asr_num_threads,
            )
        if engine == "apple-speech":
            if "apple-speech" not in self.engines.asr_available:
                return None
            return AsrSpec(engine, model, apple_bin=self.engines.asr_apple_bin)
        if engine == VOSK_ENGINE:
            if VOSK_ENGINE not in self.engines.asr_available:
                return None
            return AsrSpec(engine, model, model_dir=self.engines.asr_vosk_dir)
        if engine == COHERE_ENGINE:
            if COHERE_ENGINE not in self.engines.asr_available:
                return None
            return AsrSpec(
                engine,
                model,
                model_dir=self.engines.asr_cohere_dir,
                num_threads=self.engines.asr_num_threads,
            )
        if engine == "faster-whisper" and "faster-whisper" in self.engines.asr_available:
            return AsrSpec(
                engine,
                model,
                device=self.core_settings.asr_device,
                compute_type=self.core_settings.asr_compute_type,
            )
        return None

    def _resolve_asr_specs(self) -> list[AsrSpec]:
        specs: list[AsrSpec] = []
        primary = self._resolve_asr_spec()
        if primary is not None:
            specs.append(primary)
        for model in self.settings.asr_ensemble:
            if model == self.settings.asr_model and primary is not None:
                continue
            spec = self._spec_for_model(model)
            if spec is None:
                self._runtime_notes.append(
                    f"Ensemble candidate '{model}' is unavailable; skipping it"
                )
                continue
            if any(spec.key() == existing.key() for existing in specs):
                continue
            specs.append(spec)
        return specs

    @staticmethod
    def _member_model(spec: AsrSpec) -> str:
        if spec.engine == "apple-speech":
            return APPLE_SPEECH_MODEL
        if spec.engine == VOSK_ENGINE:
            return spec.model or VOSK_MODEL
        return spec.model

    async def _acquire_transcriber(self) -> None:
        self._transcriber_leases = []
        self._transcriber_lease = None
        if not self._asr_specs:
            self.transcriber = fallback_transcriber()
            return
        members: list[tuple[str, Transcriber]] = []
        for spec in self._asr_specs:
            model_key = self._member_model(spec)
            if spec.engine == "apple-speech":
                # The native helper owns a streaming process per session.
                members.append(
                    (
                        model_key,
                        make_transcriber(
                            spec.engine,
                            spec.model,
                            apple_bin=spec.apple_bin,
                        ),
                    )
                )
                continue
            try:
                if spec.engine == VOSK_ENGINE:
                    member = make_transcriber(spec.engine, spec.model, vosk_dir=spec.model_dir)
                    members.append((model_key, member))
                    continue
                lease = await self.pool.acquire(spec)
            except Exception as exc:  # noqa: BLE001 - keep the session alive
                log.exception(
                    "Could not acquire ASR model %s for %s: %s", spec.model, self.session_id, exc
                )
                self._runtime_notes.append(
                    f"ASR model {spec.model} unavailable; skipping it ({exc})"
                )
                continue
            self._transcriber_leases.append(lease)
            members.append((model_key, lease.transcriber))
        if not members:
            self.transcriber = fallback_transcriber()
            self._runtime_notes.append("No ASR model available; using mock transcription")
            return
        self._transcriber_lease = (
            self._transcriber_leases[0] if len(self._transcriber_leases) == 1 else None
        )
        if len(members) == 1:
            self.transcriber = members[0][1]
        else:
            self.transcriber = EnsembleTranscriber(
                members,
                timeout_s=self.core_settings.asr_ensemble_timeout_s,
            )

    async def _release_transcriber(self) -> None:
        leases = list(self._transcriber_leases)
        self._transcriber_leases = []
        self._transcriber_lease = None
        for lease in leases:
            with _suppress():
                await lease.release()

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
                keep_alive=self.core_settings.llm_keep_alive,
                num_predict=self.core_settings.llm_num_predict,
                think=self.settings.llm_think,
            )
        if wanted == "ollama":
            self._runtime_notes.append(
                "Ollama requested by this profile but unreachable; using mock reasoning"
            )
        return fallback_reasoner()

    def _build_synthesizer(self) -> SpeechSynthesizer:
        return make_speech_synthesizer(
            self.engines.tts_engine,
            self.engines.tts_voices,
            model_dir=self.core_settings.piper_dir,
            piper_bin=self.core_settings.tts_piper_bin,
        )

    def engine_info(self) -> dict[str, Any]:
        """Effective engines for this session, not just process defaults."""
        if self.transcriber is not None:
            asr_engine = self.transcriber.engine
            asr_model = self.transcriber.model
            asr_device = getattr(self.transcriber, "device", None)
            asr_compute_type = getattr(self.transcriber, "compute_type", None)
        else:
            spec = self._asr_specs[0] if self._asr_specs else self._asr_spec
            asr_engine = spec.engine if spec is not None else "mock"
            asr_model = spec.model if spec is not None else "mock-asr-1"
            asr_device = spec.device if spec is not None else "none"
            asr_compute_type = spec.compute_type if spec is not None else "none"
        if self.settings.reasoning_enabled:
            llm_engine = self.reasoner.engine
            llm_model = self.reasoner.model
        else:
            llm_engine = "off"
            llm_model = "—"
        tts_engine = self.synthesizer.engine
        return {
            "asr": {
                "engine": asr_engine,
                "model": asr_model,
                "local": True,
                "mock": asr_engine == "mock",
                "available": list(self.engines.asr_available),
                "device": asr_device,
                "compute_type": asr_compute_type,
            },
            "llm": {
                "engine": llm_engine,
                "model": llm_model,
                "local": True,
                "mock": llm_engine == "mock",
            },
            "tts": {
                "engine": tts_engine,
                "model": self.synthesizer.model,
                "local": True,
                "mock": tts_engine == "mock",
                "voices": [voice.to_dict() for voice in self.synthesizer.voices],
            },
            "notes": [*self.engines.notes, *self._runtime_notes],
            "ollama_models": list(self.engines.ollama_models),
        }

    def audio_info(self) -> dict[str, Any]:
        return recording_info(
            self.core_settings.data_dir,
            self.session_id,
            limit_bytes=self.core_settings.recording_max_bytes,
        )

    async def start(self) -> None:
        if self.transcriber is None:
            await self._acquire_transcriber()
        if (
            self.transcriber is not None
            and getattr(self.transcriber, "supports_streaming", False)
            and (self._stream_task is None or self._stream_task.done())
        ):
            try:
                await self.transcriber.start_stream(self.settings.asr_language or "en-US")
                self._streaming = True
                self._stream_task = asyncio.create_task(
                    self._stream_worker(), name=f"asr-stream-{self.session_id}"
                )
            except Exception as exc:  # noqa: BLE001 - degrade to the segment path
                await self._degrade_asr(exc)
        if not self._streaming and self._asr_task is None:
            self._asr_task = asyncio.create_task(self._asr_worker(), name=f"asr-{self.session_id}")

    async def _stop_stream(self) -> None:
        task, self._stream_task = self._stream_task, None
        self._streaming = False
        if task is not None and not task.done():
            task.cancel()
            with _suppress():
                await task
        if self.transcriber is not None and hasattr(self.transcriber, "stop_stream"):
            with _suppress():
                await self.transcriber.stop_stream()

    async def shutdown(self) -> None:
        self._closed = True
        await self._stop_stream()
        if self._reason_task and not self._reason_task.done():
            self._reason_task.cancel()
        if self._speech_task and not self._speech_task.done():
            self._speech_task.cancel()
        await self.audio_queue.put(None)
        if self._asr_task:
            with _suppress():
                await self._asr_task
        if self.transcriber is not None:
            with _suppress():
                await self.transcriber.close()
        await self._release_transcriber()
        with _suppress():
            await self.reasoner.close()
        with _suppress():
            await self.synthesizer.close()
        if self.recorder is not None:
            with _suppress():
                self.recorder.close()
        self.store.update_session(self.session_id, status="idle")

    def is_idle(self, now: float, ttl: float) -> bool:
        """True when the session has no clients, work or recent activity."""
        if self.connections or self.status != "idle":
            return False
        if self._reason_task is not None and not self._reason_task.done():
            return False
        if self._speech_task is not None and not self._speech_task.done():
            return False
        if not self.audio_queue.empty():
            return False
        return now - self._last_activity >= ttl

    def diagnostics(self) -> dict[str, Any]:
        """Small, JSON-safe snapshot used by ``/api/diagnostics``."""
        now = time.monotonic()
        return {
            "session_id": self.session_id,
            "status": self.status,
            "connections": len(self.connections),
            "audio_queue": self.audio_queue.qsize(),
            "dropped_segments": self.dropped_segments,
            "idle_s": round(now - self._last_activity, 3),
            "asr": self.engine_info()["asr"],
            "recording": self.audio_info(),
            "asr_running": bool(
                (self._asr_task and not self._asr_task.done())
                or (self._stream_task and not self._stream_task.done())
            ),
            "reason_running": bool(self._reason_task and not self._reason_task.done()),
            "speech_state": self._speech_state,
        }

    async def connect(self, websocket: WebSocket) -> Connection:
        await websocket.accept()
        connection = Connection(websocket)
        self.connections.add(connection)
        self._last_activity = time.monotonic()
        await self.start()
        self.status = "listening"
        self.store.update_session(self.session_id, status="listening")
        await connection.send(
            {
                "type": "session.snapshot",
                **self.store.snapshot(self.session_id),
                "audio": self.audio_info(),
            }
        )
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
        await connection.close()
        if not self.connections:
            self.status = "idle"
            self.store.update_session(self.session_id, status="idle")
            if self._speech_state != "idle":
                await self.stop_speech(reason="no-clients")
            if self._streaming:
                await self._stop_stream()
            else:
                segment = self.segmenter.flush()
                if segment is not None:
                    await self._queue_segment(segment)
        await self.broadcast({"type": "presence", "clients": len(self.connections)})

    async def broadcast(self, payload: dict[str, Any]) -> None:
        if not self.connections:
            return
        text = json.dumps(payload)
        stale: list[Connection] = []
        for connection in list(self.connections):
            if connection.closed:
                stale.append(connection)
                continue
            connection.send_text(text)
        for connection in stale:
            self.connections.discard(connection)
            await connection.close()

    # --- inbound ------------------------------------------------------
    async def handle_audio(self, data: bytes) -> None:
        self._last_activity = time.monotonic()
        if len(data) < 2:
            return
        if len(data) % 2:
            data = data[:-1]

        # Persist first: replay and benchmark data must survive an ASR failure.
        if self.recorder is not None:
            recorder = self.recorder
            try:
                recorder.write(data)
            except RecordingLimitError as exc:
                log.warning("Audio recording limit reached for %s: %s", self.session_id, exc)
                with _suppress():
                    recorder.close()
                self.recorder = None
                await self.broadcast(
                    {
                        "type": "warning",
                        "message": (
                            f"Audio recording stopped at its "
                            f"{exc.limit_bytes / 1024**2:.2f} MB budget. "
                            "Transcription continues; raise CTRA_RECORDING_MAX_GB "
                            "or delete old recordings to record more."
                        ),
                    }
                )
                await self.broadcast({"type": "audio.progress", "audio": self.audio_info()})
            except Exception as exc:  # noqa: BLE001 - keep transcription alive
                log.exception("Audio recording failed for %s: %s", self.session_id, exc)
                self.recorder = None
                await self.broadcast(
                    {
                        "type": "warning",
                        "message": f"Audio recording stopped: {exc}",
                    }
                )
            else:
                ratio = recorder.limit_ratio
                if not self._recording_warned and ratio is not None and ratio >= 0.8:
                    self._recording_warned = True
                    await self.broadcast(
                        {
                            "type": "warning",
                            "message": (
                                f"Audio recording is at {ratio * 100:.0f}% of its "
                                "budget. Raise CTRA_RECORDING_MAX_GB or delete old "
                                "recordings before it stops."
                            ),
                        }
                    )

        pcm = np.frombuffer(data, dtype=np.int16)
        if self._streaming and self.transcriber is not None:
            try:
                await self.transcriber.feed_stream(pcm, self.segmenter.sample_rate)
                self.segmenter.push(pcm)
            except Exception as exc:  # noqa: BLE001 - degrade to the segment path
                await self._degrade_asr(exc)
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
            if self.recorder is not None and now - self._last_audio_info_at >= 1.0:
                self._last_audio_info_at = now
                await self.broadcast({"type": "audio.progress", "audio": self.audio_info()})
            return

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
        if self.recorder is not None and now - self._last_audio_info_at >= 1.0:
            self._last_audio_info_at = now
            await self.broadcast({"type": "audio.progress", "audio": self.audio_info()})

        for segment in segments:
            await self._queue_segment(segment)

    async def _queue_segment(self, segment: Segment) -> None:
        try:
            self.audio_queue.put_nowait(segment)
        except asyncio.QueueFull:
            # Keep the freshest audio rather than stalling the socket.
            self.dropped_segments += 1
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
        self._last_activity = time.monotonic()
        kind = message.get("type")
        if kind == "control.ping":
            await self.broadcast({"type": "pong", "ts": time.time()})
            return
        if kind == "control.reason":
            prompt = message.get("prompt")
            asyncio.create_task(self.reason_now(prompt=prompt), name=f"reason-{self.session_id}")
            return
        if kind == "control.speak":
            reasoning_id = message.get("reasoning_id")
            text = str(message.get("text") or "").strip()
            if not text and reasoning_id:
                record = self._find_reasoning(str(reasoning_id))
                if record is not None:
                    text = str(record["text"])
            if not text:
                latest = self.store.list_reasoning(self.session_id, limit=1)
                if latest:
                    text = str(latest[-1]["text"])
            if not text.strip():
                await self.broadcast(
                    {
                        "type": "warning",
                        "message": "Nothing to speak yet; reason first or pass text.",
                    }
                )
                return
            if self._speech_task and not self._speech_task.done():
                self._speech_task.cancel()
            self._speech_task = asyncio.create_task(
                self.speak_now(
                    text,
                    language=message.get("language"),
                    voice=message.get("voice"),
                    trigger=str(reasoning_id) if reasoning_id else None,
                    source="manual",
                ),
                name=f"speak-{self.session_id}",
            )
            return
        if kind == "control.stop_speech":
            await self.stop_speech(reason="operator")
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
            if updated.asr_engine == SHERPA_ENGINE:
                self.settings = updated.model_copy(update={"asr_model": SHERPA_MODEL})
            self.store.update_session(self.session_id, settings=self.settings.model_dump())
            if not updated.speak_replies and self._speech_state != "idle":
                await self.stop_speech(reason="settings")
            if (updated.asr_engine, updated.asr_model, tuple(updated.asr_ensemble)) != (
                previous.asr_engine,
                previous.asr_model,
                tuple(previous.asr_ensemble),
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
                    "settings": self.settings.model_dump(),
                    "engines": self.engine_info(),
                }
            )
            return
        await self.broadcast({"type": "warning", "message": f"Unknown control message: {kind}"})

    # --- engines ------------------------------------------------------
    async def _swap_transcriber(self) -> None:
        await self._stop_stream()
        old = self.transcriber
        old_leases = list(self._transcriber_leases)
        self.transcriber = None
        self._transcriber_leases = []
        self._transcriber_lease = None
        self._asr_spec = self._resolve_asr_spec()
        self._asr_specs = self._resolve_asr_specs()
        await self._acquire_transcriber()
        if old is not None:
            with _suppress():
                await old.close()
        for lease in old_leases:
            with _suppress():
                await lease.release()
        if self.connections:
            await self.start()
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
        old_leases = list(self._transcriber_leases)
        self.transcriber = fallback_transcriber()
        self._transcriber_leases = []
        self._transcriber_lease = None
        self._asr_spec = None
        self._asr_specs = []
        self._runtime_notes.append(f"ASR failed; using mock transcription ({exc})")
        if old is not None:
            with _suppress():
                await old.close()
        for lease in old_leases:
            with _suppress():
                await lease.release()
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

    # --- speech -------------------------------------------------------
    def _find_reasoning(self, reasoning_id: str) -> dict[str, Any] | None:
        return next(
            (
                item
                for item in self.store.list_reasoning(self.session_id, limit=50)
                if item["id"] == reasoning_id
            ),
            None,
        )

    # --- streaming speech --------------------------------------------
    def _start_speech_stream(
        self,
        *,
        language: str | None,
        trigger: str | None,
        source: str,
    ) -> _SpeechStream:
        if self._speech_task is not None and not self._speech_task.done():
            self._speech_task.cancel()
        self._speech_generation += 1
        stream = _SpeechStream(
            speech_id=new_id("sp_"),
            language=language,
            voice=self.settings.tts_voice,
            trigger=trigger,
            source=source,
        )
        self._speech_stream = stream
        self._speech_current_id = stream.speech_id
        self._speech_state = "synthesizing"
        self._speech_task = asyncio.create_task(
            self._speech_stream_worker(stream), name=f"speak-{self.session_id}"
        )
        return stream

    def _enqueue_speech(self, stream: _SpeechStream, text: str) -> None:
        clean = " ".join(str(text).split()).strip()
        if not clean:
            return
        stream.enqueued.append(clean)
        stream.queue.put_nowait(clean)

    def _close_speech_stream(self, stream: _SpeechStream, final_text: str) -> None:
        stream.final_text = final_text
        stream.queue.put_nowait(None)

    def _cancel_speech_stream(self, stream: _SpeechStream) -> None:
        if self._speech_stream is stream:
            self._speech_stream = None
        if self._speech_task is not None and not self._speech_task.done():
            self._speech_task.cancel()
        self._speech_state = "idle"

    async def _speech_stream_worker(self, stream: _SpeechStream) -> None:
        started = time.perf_counter()
        pending: dict[str, Any] | None = None
        started_event = False
        index = 0
        first_chunk_ms: int | None = None
        total_latency_ms = 0
        total_duration_ms = 0
        generation = self._speech_generation

        try:
            while True:
                text = await stream.queue.get()
                if text is None:
                    break
                if generation != self._speech_generation:
                    return
                chunk_started = time.perf_counter()
                try:
                    speech = await self._synthesize(text, stream.language, stream.voice)
                except asyncio.CancelledError:
                    raise
                except Exception as exc:  # noqa: BLE001
                    if generation != self._speech_generation:
                        return
                    if self.synthesizer.engine == "mock":
                        await self._speech_failed(stream.speech_id, exc)
                        return
                    await self._degrade_speech(exc)
                    try:
                        speech = await self._synthesize(text, stream.language, stream.voice)
                    except Exception as retry_exc:  # noqa: BLE001
                        await self._speech_failed(stream.speech_id, retry_exc)
                        return

                if generation != self._speech_generation:
                    return
                chunk_latency_ms = int((time.perf_counter() - chunk_started) * 1000)
                if first_chunk_ms is None:
                    first_chunk_ms = int((time.perf_counter() - started) * 1000)
                total_latency_ms += chunk_latency_ms
                total_duration_ms += speech.duration_ms
                event = {
                    "id": stream.speech_id,
                    "index": index,
                    "chunk_count": 0,
                    "text": text,
                    "engine": speech.engine,
                    "model": speech.model,
                    "voice": speech.voice,
                    "language": stream.language,
                    "mime": speech.mime,
                    "duration_ms": speech.duration_ms,
                    "latency_ms": chunk_latency_ms,
                    "audio": base64.b64encode(speech.audio).decode("ascii"),
                    "trigger": stream.trigger,
                    "source": stream.source,
                }
                if not started_event:
                    started_event = True
                    await self.broadcast(
                        {
                            "type": "speech.start",
                            "id": stream.speech_id,
                            "text": text,
                            "engine": speech.engine,
                            "model": speech.model,
                            "voice": speech.voice,
                            "language": stream.language,
                            "trigger": stream.trigger,
                            "source": stream.source,
                            "chars": len(text),
                            "words": len(text.split()),
                            "chunk_count": 0,
                        }
                    )
                if pending is not None:
                    await self.broadcast({"type": "speech.chunk", **pending})
                pending = event
                index += 1

            if pending is None:
                return
            final_text = stream.final_text or " ".join(stream.enqueued)
            realtime = (
                round(total_duration_ms / total_latency_ms, 2)
                if total_latency_ms and total_duration_ms
                else None
            )
            log.info(
                "tts session=%s engine=%s model=%s voice=%s chunks=%d "
                "first_chunk=%dms latency=%dms audio=%dms realtime=%s chars=%d "
                "words=%d",
                self.session_id,
                pending["engine"],
                pending["model"],
                pending["voice"],
                index,
                first_chunk_ms or 0,
                total_latency_ms,
                total_duration_ms,
                f"{realtime:.2f}x" if realtime else "n/a",
                len(final_text),
                len(final_text.split()),
            )
            await self.broadcast(
                {
                    "type": "speech.final",
                    **pending,
                    "chunk_count": index,
                    "text": final_text,
                    "chars": len(final_text),
                    "words": len(final_text.split()),
                    "duration_ms": total_duration_ms,
                    "latency_ms": total_latency_ms,
                    "first_chunk_ms": first_chunk_ms,
                    "realtime_factor": realtime,
                }
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            log.exception("Streaming speech failed for %s: %s", self.session_id, exc)
            await self._speech_failed(stream.speech_id, exc)
        finally:
            if self._speech_stream is stream:
                self._speech_stream = None
                self._speech_state = "idle"

    def _schedule_speech(
        self,
        text: str,
        *,
        language: str | None,
        trigger: str | None,
        source: str = "auto",
    ) -> None:
        if not self.settings.speak_replies or not text.strip():
            return
        if self._speech_task and not self._speech_task.done():
            self._speech_task.cancel()
        self._speech_task = asyncio.create_task(
            self.speak_now(text, language=language, trigger=trigger, source=source),
            name=f"speak-{self.session_id}",
        )

    async def speak_now(
        self,
        text: str,
        *,
        language: str | None = None,
        voice: str | None = None,
        trigger: str | None = None,
        source: str = "manual",
    ) -> None:
        clean = " ".join(str(text).split()).strip()[: self.core_settings.tts_max_chars]
        if not clean:
            return

        speech_id = new_id("sp_")
        self._speech_generation += 1
        generation = self._speech_generation
        language = language or self._speech_language()
        voice = voice or self.settings.tts_voice
        self._speech_current_id = speech_id
        self._speech_state = "synthesizing"
        chars = len(clean)
        words = len(clean.split())
        chunk_chars = min(self.core_settings.tts_chunk_chars, self.core_settings.tts_max_chars)
        chunks = split_speech(clean, chunk_chars)
        if not chunks:
            return

        await self.broadcast(
            {
                "type": "speech.start",
                "id": speech_id,
                "text": clean,
                "engine": self.synthesizer.engine,
                "model": self.synthesizer.model,
                "voice": voice,
                "language": language,
                "trigger": trigger,
                "source": source,
                "chars": chars,
                "words": words,
                "chunk_count": len(chunks),
            }
        )

        total_duration_ms = 0
        total_latency_ms = 0
        total_audio_bytes = 0
        first_chunk_latency_ms: int | None = None
        for index, chunk in enumerate(chunks):
            if generation != self._speech_generation:
                return

            chunk_started = time.perf_counter()
            try:
                speech = await self._synthesize(chunk, language, voice)
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001
                if generation != self._speech_generation:
                    return
                if self.synthesizer.engine == "mock":
                    await self._speech_failed(speech_id, exc)
                    return
                await self._degrade_speech(exc)
                try:
                    speech = await self._synthesize(chunk, language, voice)
                except Exception as retry_exc:  # noqa: BLE001
                    await self._speech_failed(speech_id, retry_exc)
                    return

            if generation != self._speech_generation:
                return

            chunk_latency_ms = int((time.perf_counter() - chunk_started) * 1000)
            if first_chunk_latency_ms is None:
                first_chunk_latency_ms = chunk_latency_ms
            total_latency_ms += chunk_latency_ms
            total_duration_ms += speech.duration_ms
            total_audio_bytes += len(speech.audio)
            self._speech_state = "playing"
            event = {
                "id": speech_id,
                "index": index,
                "chunk_count": len(chunks),
                "text": chunk,
                "engine": speech.engine,
                "model": speech.model,
                "voice": speech.voice,
                "language": language,
                "mime": speech.mime,
                "duration_ms": speech.duration_ms,
                "latency_ms": chunk_latency_ms,
                "audio": base64.b64encode(speech.audio).decode("ascii"),
                "trigger": trigger,
                "source": source,
            }
            if index < len(chunks) - 1:
                await self.broadcast({"type": "speech.chunk", **event})
                continue

            realtime = (
                round(total_duration_ms / total_latency_ms, 2)
                if total_latency_ms and total_duration_ms
                else None
            )
            log.info(
                "tts session=%s engine=%s model=%s voice=%s chunks=%d "
                "first_chunk=%dms latency=%dms audio=%dms realtime=%s chars=%d "
                "words=%d bytes=%d",
                self.session_id,
                speech.engine,
                speech.model,
                speech.voice,
                len(chunks),
                first_chunk_latency_ms or 0,
                total_latency_ms,
                total_duration_ms,
                f"{realtime:.2f}x" if realtime else "n/a",
                chars,
                words,
                total_audio_bytes,
            )
            await self.broadcast(
                {
                    "type": "speech.final",
                    **event,
                    "text": clean,
                    "chars": chars,
                    "words": words,
                    "duration_ms": total_duration_ms,
                    "latency_ms": total_latency_ms,
                    "first_chunk_ms": first_chunk_latency_ms,
                    "realtime_factor": realtime,
                }
            )

    async def _synthesize(self, text: str, language: str | None, voice: str | None):
        async with self._speech_lock:
            return await self.synthesizer.synthesize(text, language=language, voice=voice)

    async def _speech_failed(self, speech_id: str, exc: Exception) -> None:
        self._speech_state = "idle"
        await self.broadcast(
            {
                "type": "speech.failed",
                "id": speech_id,
                "message": f"Voice output failed: {exc}",
            }
        )

    async def stop_speech(self, *, reason: str = "operator") -> None:
        self._speech_generation += 1
        self._speech_stream = None
        task = self._speech_task
        if task is not None and not task.done() and task is not asyncio.current_task():
            task.cancel()
        speech_id = self._speech_current_id
        self._speech_current_id = None
        self._speech_state = "idle"
        await self.broadcast({"type": "speech.stopped", "id": speech_id, "reason": reason})

    async def _degrade_speech(self, exc: Exception) -> None:
        log.exception("Speech synthesis failed, falling back to mock: %s", exc)
        old = self.synthesizer
        self.engines.tts_engine = "mock"
        self.engines.tts_model = MOCK_TTS_MODEL
        self.engines.tts_voices = [Voice(name="mock", language=None)]
        self.synthesizer = fallback_speech_synthesizer()
        with _suppress():
            await old.close()
        await self.broadcast(
            {
                "type": "tts.status",
                "engine": "mock",
                "model": MOCK_TTS_MODEL,
                "voices": [{"name": "mock", "language": None}],
                "degraded": True,
                "reason": str(exc),
            }
        )
        await self.broadcast(
            {
                "type": "error",
                "message": f"Voice output failed ({exc}). Switched this session to the mock voice.",
            }
        )

    def _speech_language(self) -> str:
        utterances = self.store.list_utterances(self.session_id, limit=1)
        return self._response_language(utterances)

    # --- ASR loop -----------------------------------------------------
    async def _stream_worker(self) -> None:
        transcriber = self.transcriber
        if transcriber is None or not hasattr(transcriber, "stream_events"):
            return
        try:
            async for event in transcriber.stream_events():
                if event.kind == "partial":
                    if event.text:
                        await self.broadcast(
                            {
                                "type": "transcript.partial",
                                "text": event.text,
                                "language": event.language,
                                "start_ms": event.start_ms,
                                "end_ms": event.end_ms,
                            }
                        )
                    continue
                text = event.text.strip()
                if not text:
                    continue
                self._last_activity = time.monotonic()
                try:
                    utterance = self.store.add_utterance(
                        self.session_id,
                        text,
                        event.start_ms,
                        event.end_ms,
                        event.language,
                        latency_ms=max(0, event.latency_ms),
                        words=word_timings(
                            text,
                            (),
                            event.start_ms,
                            event.end_ms,
                        ),
                    )
                except sqlite3.IntegrityError:
                    log.info(
                        "Session %s was deleted during streaming ASR; dropping result",
                        self.session_id,
                    )
                    return
                await self.broadcast(
                    {
                        "type": "utterance.final",
                        "utterance": utterance,
                        "timings": {
                            "queue_ms": 0,
                            "asr_wait_ms": 0,
                            "asr_ms": max(0, event.latency_ms),
                            "audio_ms": max(0, event.end_ms - event.start_ms),
                        },
                    }
                )
                if self.settings.reasoning_enabled and self.settings.auto_reason:
                    self._utterances_since_reason += 1
                    if self._utterances_since_reason >= self.settings.reason_every:
                        self._utterances_since_reason = 0
                        self._schedule_reason(trigger=utterance["id"])
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            await self._degrade_asr(exc)
        finally:
            if self._streaming:
                self._streaming = False

    async def _asr_worker(self) -> None:
        while True:
            segment = await self.audio_queue.get()
            if segment is None:
                return
            started = time.perf_counter()
            transcriber = self.transcriber
            if transcriber is None:
                continue
            try:
                result = await transcriber.transcribe(
                    segment.pcm, self.segmenter.sample_rate, self.settings.asr_language
                )
            except Exception as exc:  # noqa: BLE001
                await self._degrade_asr(exc)
                continue
            self._last_activity = time.monotonic()
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            queue_ms = int((started - segment.closed_at) * 1000) if segment.closed_at else None
            text = result.text.strip()
            if not text:
                continue
            audio_ms = segment.duration_ms
            realtime = (audio_ms / elapsed_ms) if elapsed_ms else None
            log.info(
                "asr session=%s engine=%s queue=%sms latency=%dms audio=%dms realtime=%s chars=%d",
                self.session_id,
                transcriber.engine,
                queue_ms if queue_ms is not None else "n/a",
                elapsed_ms,
                audio_ms,
                f"{realtime:.2f}x" if realtime else "n/a",
                len(text),
            )
            candidate_rows = (
                [dict(candidate) for candidate in result.candidates]
                if getattr(result, "candidates", ())
                else None
            )
            try:
                utterance = self.store.add_utterance(
                    self.session_id,
                    text,
                    segment.start_ms,
                    segment.end_ms,
                    result.language,
                    latency_ms=elapsed_ms,
                    words=word_timings(
                        text,
                        result.words,
                        segment.start_ms,
                        segment.end_ms,
                    ),
                    candidates=candidate_rows,
                    fusion=result.fusion,
                )
            except sqlite3.IntegrityError:
                log.info(
                    "Session %s was deleted during transcription; dropping result",
                    self.session_id,
                )
                return
            await self.broadcast(
                {
                    "type": "utterance.final",
                    "utterance": utterance,
                    "timings": {
                        "queue_ms": queue_ms,
                        "asr_wait_ms": getattr(result, "wait_ms", None),
                        "asr_ms": elapsed_ms,
                        "audio_ms": audio_ms,
                    },
                    **(
                        {
                            "fusion": utterance.get("fusion"),
                            "candidates": utterance.get("candidates"),
                        }
                        if utterance.get("candidates")
                        else {}
                    ),
                }
            )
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
            if self.store.get_session(self.session_id) is None:
                return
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
            system_prompt = self.settings.system_prompt
            messages = [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content},
            ]
            await self.broadcast(
                {
                    "type": "reasoning.start",
                    "id": reasoning_id,
                    "trigger": trigger,
                    "engine": self.reasoner.engine,
                    "model": self.reasoner.model,
                    "system_prompt": system_prompt,
                    "input": user_content,
                }
            )

            chunks: list[str] = []
            speech_stream: _SpeechStream | None = None
            speech_buffer = ""
            speech_fenced = False
            if self.settings.speak_replies:
                speech_stream = self._start_speech_stream(
                    language=language,
                    trigger=reasoning_id,
                    source="auto",
                )
            first_token_ms: int | None = None
            try:
                async for delta in self.reasoner.stream_chat(messages):
                    if first_token_ms is None:
                        first_token_ms = int((time.perf_counter() - started) * 1000)
                    chunks.append(delta)
                    if speech_stream is not None:
                        speech_buffer += delta
                        if "```" in speech_buffer:
                            speech_buffer = speech_buffer.split("```", 1)[0]
                            speech_fenced = True
                        if not speech_fenced:
                            sentences, speech_buffer = _complete_sentences(speech_buffer)
                            for sentence in sentences:
                                self._enqueue_speech(speech_stream, sentence)
                    await self.broadcast(
                        {"type": "reasoning.delta", "id": reasoning_id, "text": delta}
                    )
            except Exception as exc:  # noqa: BLE001
                if speech_stream is not None:
                    self._cancel_speech_stream(speech_stream)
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
            usage = getattr(self.reasoner, "last_usage", None)
            prompt_tokens = usage.prompt_tokens if usage else None
            completion_tokens = usage.completion_tokens if usage else None
            total_tokens = usage.total_tokens if usage else None
            tokens_per_second = (
                round(completion_tokens / (latency_ms / 1000), 1)
                if completion_tokens and latency_ms
                else None
            )
            log.info(
                "reasoning session=%s engine=%s model=%s latency=%dms first_token=%sms "
                "prompt_tokens=%s completion_tokens=%s total_tokens=%s tok/s=%s",
                self.session_id,
                self.reasoner.engine,
                self.reasoner.model,
                latency_ms,
                first_token_ms,
                prompt_tokens,
                completion_tokens,
                total_tokens,
                tokens_per_second,
            )
            try:
                record = self.store.add_reasoning(
                    self.session_id,
                    text,
                    self.reasoner.engine,
                    self.reasoner.model,
                    latency_ms,
                    trigger=trigger,
                    prompt=prompt,
                    reasoning_id=reasoning_id,
                    prompt_tokens=prompt_tokens,
                    completion_tokens=completion_tokens,
                    total_tokens=total_tokens,
                    system_prompt=system_prompt,
                    input=user_content,
                )
            except sqlite3.IntegrityError:
                if speech_stream is not None:
                    self._cancel_speech_stream(speech_stream)
                log.info(
                    "Session %s was deleted during reasoning; dropping result",
                    self.session_id,
                )
                return
            await self.broadcast(
                {
                    "type": "reasoning.final",
                    "reasoning": record,
                    "pending_actions": len(proposed),
                }
            )
            if speech_stream is not None:
                spoken = "" if text == "(action only)" else " ".join(text.split())
                remaining = spoken
                joined = " ".join(speech_stream.enqueued)
                if joined and spoken.startswith(joined):
                    remaining = spoken[len(joined) :].lstrip()
                if remaining:
                    self._enqueue_speech(speech_stream, remaining)
                self._close_speech_stream(speech_stream, spoken)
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

        started = time.perf_counter()
        result = self.executor.execute(self.session_id, action["id"], action_type, payload)
        latency_ms = int((time.perf_counter() - started) * 1000)
        updated = self.store.update_action(
            action["id"], result.status, result.result, latency_ms=latency_ms
        )
        log.info(
            "action session=%s type=%s status=%s latency=%dms",
            self.session_id,
            action_type,
            result.status,
            latency_ms,
        )
        await self.broadcast(
            {
                "type": "action.executed",
                "action": updated,
                "artifact": result.artifact,
            }
        )


class SessionCapacityError(RuntimeError):
    """Raised when the process is already serving the configured maximum."""


class RuntimeHub:
    def __init__(
        self,
        store: Store,
        settings: Settings,
        engines: EngineStatus,
        pool: ModelPool | None = None,
    ) -> None:
        self.store = store
        self.settings = settings
        self.engines = engines
        self.pool = (
            pool
            if pool is not None
            else ModelPool(
                self._build_asr,
                concurrency=settings.asr_concurrency,
                idle_seconds=settings.model_idle_s,
            )
        )
        self._runtimes: dict[str, SessionRuntime] = {}
        self._evict_task: asyncio.Task[None] | None = None

    @staticmethod
    def _build_asr(spec: AsrSpec) -> Transcriber:
        return make_transcriber(
            spec.engine,
            spec.model,
            model_dir=spec.model_dir,
            num_threads=spec.num_threads,
            device=spec.device,
            compute_type=spec.compute_type,
            apple_bin=spec.apple_bin,
        )

    def start(self) -> None:
        if self._evict_task is None:
            self._evict_task = asyncio.create_task(self._evict_loop(), name="ctra-model-evict")

    async def _evict_loop(self) -> None:
        interval = max(5.0, min(60.0, self.settings.model_idle_s / 2 or 5.0))
        while True:
            await asyncio.sleep(interval)
            with _suppress():
                await self.evict_idle()

    async def evict_idle(self) -> int:
        now = time.monotonic()
        stale = [
            session_id
            for session_id, runtime in list(self._runtimes.items())
            if runtime.is_idle(now, self.settings.model_idle_s)
        ]
        for session_id in stale:
            await self.close(session_id)
        await self.pool.evict_idle()
        return len(stale)

    async def get(self, session_id: str) -> SessionRuntime | None:
        runtime = self._runtimes.get(session_id)
        if runtime is not None:
            return runtime
        session = self.store.get_session(session_id)
        if session is None:
            return None
        cap = self.settings.max_sessions
        if cap > 0 and len(self._runtimes) >= cap:
            raise SessionCapacityError(
                f"This process already serves {len(self._runtimes)} sessions "
                f"(CTRA_MAX_SESSIONS={cap}). Close one or raise the limit."
            )
        runtime = SessionRuntime(session, self.store, self.settings, self.engines, self.pool)
        self._runtimes[session_id] = runtime
        await runtime.start()
        return runtime

    async def close(self, session_id: str) -> None:
        runtime = self._runtimes.pop(session_id, None)
        if runtime is not None:
            await runtime.shutdown()
        if self.settings.recording_max_total_bytes or self.settings.recording_max_age_days:
            removed = enforce_recording_retention(
                self.settings.data_dir,
                max_age_days=self.settings.recording_max_age_days,
                max_total_bytes=self.settings.recording_max_total_bytes,
                active_session_ids=set(self._runtimes),
            )
            if removed:
                log.info("retention removed %d old recording(s)", len(removed))

    async def close_all(self) -> None:
        task, self._evict_task = self._evict_task, None
        if task is not None:
            task.cancel()
            with _suppress():
                await task
        for session_id in list(self._runtimes):
            await self.close(session_id)
        await self.pool.close_all()

    def stats(self) -> dict[str, Any]:
        return {
            "sessions": len(self._runtimes),
            "max_sessions": self.settings.max_sessions,
            "model_idle_s": self.settings.model_idle_s,
            "asr_concurrency": self.settings.asr_concurrency,
            "pool": self.pool.stats(),
        }

    def diagnostics(self) -> dict[str, Any]:
        return {
            **self.stats(),
            "runtimes": [runtime.diagnostics() for runtime in self._runtimes.values()],
        }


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
