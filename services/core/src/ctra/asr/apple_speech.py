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
import json
import logging
import shutil
from pathlib import Path

import numpy as np

from ctra.asr.base import Transcript, resample_linear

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
            await self._stop()
