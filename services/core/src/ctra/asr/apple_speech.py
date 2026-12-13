"""Apple SpeechAnalyzer adapter for macOS 27+.

The native helper lives in ``native/ctra-asr`` and speaks newline-delimited JSON
over stdin/stdout. This adapter keeps one helper process alive so the system
speech asset and process state are reused across utterances.

It is deliberately opt-in (``CTRA_ASR_ENGINE=apple-speech``): Apple's transcriber
needs a locale and does not expose Whisper-style automatic language detection.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import logging
import shutil
from pathlib import Path

import numpy as np

from ctra.asr.base import StreamEvent, Transcript, resample_linear

log = logging.getLogger(__name__)

DEFAULT_LOCALE = "en-US"


def default_binary() -> Path | None:
    """Find the built helper without requiring an install step."""
    explicit = shutil.which("ctra-asr")
    if explicit:
        return Path(explicit)
    repo = Path(__file__).resolve().parents[5]
    candidate = repo / "native/ctra-asr/.build/release/ctra-asr"
    return candidate if candidate.is_file() else None


class AppleSpeechTranscriber:
    engine = "apple-speech"
    model = "apple-speech"
    supports_streaming = True

    def __init__(
        self,
        *,
        binary: Path | None = None,
        locale: str = DEFAULT_LOCALE,
        timeout: float = 90.0,
    ) -> None:
        self.binary = binary or default_binary()
        if self.binary is None:
            raise RuntimeError(
                "Apple Speech helper is not built; run `make native-build` "
                "or set CTRA_APPLE_ASR_BIN"
            )
        self.locale = locale
        self.timeout = timeout
        self._process: asyncio.subprocess.Process | None = None
        self._lock = asyncio.Lock()
        self._stream_process: asyncio.subprocess.Process | None = None
        self._stream_queue: asyncio.Queue[dict | None] | None = None
        self._stream_task: asyncio.Task[None] | None = None

    async def _ensure_process(self) -> asyncio.subprocess.Process:
        if self._process is not None and self._process.returncode is None:
            return self._process
        await self._stop()
        self._process = await asyncio.create_subprocess_exec(
            str(self.binary),
            "--stdio",
            "--locale",
            self.locale,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        return self._process

    async def _stop(self) -> None:
        process = self._process
        self._process = None
        if process is None or process.returncode is not None:
            return
        if process.stdin is not None:
            process.stdin.close()
        process.terminate()
        try:
            await asyncio.wait_for(process.wait(), timeout=5)
        except TimeoutError:
            process.kill()
            await process.wait()

    async def transcribe(
        self, pcm: np.ndarray, sample_rate: int, language: str | None
    ) -> Transcript:
        samples = pcm
        if sample_rate != 16_000:
            samples = (
                resample_linear(pcm.astype(np.float32) / 32768.0, sample_rate, 16_000)
                * 32768.0
            ).astype(np.int16)
        payload = {
            "pcm": base64.b64encode(samples.astype("<i2", copy=False).tobytes()).decode("ascii"),
            "locale": language or self.locale,
        }
        async with self._lock:
            process = await self._ensure_process()
            assert process.stdin is not None and process.stdout is not None
            process.stdin.write((json.dumps(payload) + "\n").encode())
            await process.stdin.drain()
            deadline = asyncio.get_running_loop().time() + self.timeout
            while True:
                remaining = deadline - asyncio.get_running_loop().time()
                if remaining <= 0:
                    await self._stop()
                    raise TimeoutError("Apple Speech helper timed out")
                try:
                    line = await asyncio.wait_for(process.stdout.readline(), timeout=remaining)
                except TimeoutError:
                    await self._stop()
                    raise
                if not line:
                    await self._stop()
                    raise RuntimeError("Apple Speech helper exited")
                event = json.loads(line)
                if event.get("type") != "final":
                    continue
                return Transcript(
                    text=str(event.get("text") or "").strip(),
                    language=str(event.get("language") or language or self.locale),
                )

    async def close(self) -> None:
        async with self._lock:
            await self._stop_stream()
            await self._stop()

    # --- continuous streaming ----------------------------------------
    async def start_stream(self, language: str | None = None) -> None:
        async with self._lock:
            await self._stop_stream()
            locale = language or self.locale
            process = await asyncio.create_subprocess_exec(
                str(self.binary),
                "--stream",
                "--locale",
                locale,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
            )
            assert process.stdin is not None and process.stdout is not None
            process.stdin.write(
                (json.dumps({"type": "start", "locale": locale}) + "\n").encode()
            )
            await process.stdin.drain()
            # Wait for the helper to finish loading the asset/analyzer before
            # the reader task starts consuming results.
            while True:
                line = await asyncio.wait_for(process.stdout.readline(), timeout=self.timeout)
                if not line:
                    await self._stop_process(process)
                    raise RuntimeError("Apple Speech stream exited during start")
                event = json.loads(line)
                if event.get("type") == "ready":
                    break
            queue: asyncio.Queue[dict | None] = asyncio.Queue()
            self._stream_process = process
            self._stream_queue = queue
            self._stream_task = asyncio.create_task(
                self._stream_reader(process, queue), name="apple-speech-reader"
            )

    async def _stream_reader(
        self, process: asyncio.subprocess.Process, queue: asyncio.Queue[dict | None]
    ) -> None:
        assert process.stdout is not None
        try:
            while True:
                line = await process.stdout.readline()
                if not line:
                    break
                queue.put_nowait(json.loads(line))
        except Exception:  # noqa: BLE001 - surfaced as a closed stream
            log.exception("Apple Speech stream reader failed")
        finally:
            queue.put_nowait(None)

    async def feed_stream(self, pcm: np.ndarray, sample_rate: int) -> None:
        process = self._stream_process
        if process is None or process.stdin is None or process.returncode is not None:
            raise RuntimeError("Apple Speech stream is not running")
        samples = pcm
        if sample_rate != 16_000:
            samples = (
                resample_linear(pcm.astype(np.float32) / 32768.0, sample_rate, 16_000)
                * 32768.0
            ).astype(np.int16)
        payload = {
            "type": "pcm",
            "pcm": base64.b64encode(
                samples.astype("<i2", copy=False).tobytes()
            ).decode("ascii"),
        }
        process.stdin.write((json.dumps(payload) + "\n").encode())
        await process.stdin.drain()

    async def stream_events(self):
        queue = self._stream_queue
        if queue is None:
            return
        while True:
            event = await queue.get()
            if event is None:
                return
            kind = event.get("type")
            if kind == "stream_end":
                return
            if kind not in {"partial", "final"}:
                continue
            language = event.get("language")
            if isinstance(language, str):
                language = language.split("_", 1)[0]
            yield StreamEvent(
                kind=kind,
                text=str(event.get("text") or "").strip(),
                language=language,
                start_ms=int(event.get("start_ms") or 0),
                end_ms=int(event.get("end_ms") or 0),
                latency_ms=int(event.get("latency_ms") or 0),
            )

    async def _stop_process(self, process: asyncio.subprocess.Process) -> None:
        if process.returncode is not None:
            return
        if process.stdin is not None:
            process.stdin.close()
        process.terminate()
        try:
            await asyncio.wait_for(process.wait(), timeout=5)
        except TimeoutError:
            process.kill()
            await process.wait()

    async def stop_stream(self) -> None:
        await self._stop_stream()

    async def _stop_stream(self) -> None:
        process = self._stream_process
        task = self._stream_task
        self._stream_process = None
        self._stream_task = None
        self._stream_queue = None
        if process is not None and process.returncode is None:
            if process.stdin is not None:
                try:
                    process.stdin.write(b'{"type":"end"}\n')
                    await process.stdin.drain()
                    process.stdin.close()
                except (BrokenPipeError, ConnectionResetError):
                    pass
            try:
                await asyncio.wait_for(process.wait(), timeout=10)
            except TimeoutError:
                await self._stop_process(process)
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
