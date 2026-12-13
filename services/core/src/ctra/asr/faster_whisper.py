from __future__ import annotations

import asyncio
import logging
import platform
import sys
from typing import Any

import numpy as np

from ctra.asr.base import Transcript, WordTiming, resample_linear

log = logging.getLogger(__name__)

_DEVICES = {"auto", "cpu", "cuda", "mps"}


def resolve_device(requested: str) -> str:
    """Pick the effective CTranslate2 device for an ``auto`` request.

    CTranslate2's own ``auto`` selects CUDA when available and CPU otherwise.
    Apple Silicon has a Metal/MPS backend that ``auto`` does not consider, so it
    is selected explicitly here. The runtime falls back to CPU if the model
    cannot be loaded on the chosen device.
    """
    value = (requested or "auto").strip().lower()
    if value in _DEVICES and value != "auto":
        return value
    if sys.platform == "darwin" and platform.machine().lower() in {"arm64", "aarch64"}:
        return "mps"
    return "auto"


def resolve_compute_type(requested: str, device: str) -> str:
    """Choose a compute type that the selected backend can actually run."""
    value = (requested or "auto").strip().lower()
    if value not in {"", "auto"}:
        return value
    if device in {"mps", "cuda"}:
        return "float16"
    return "int8"


class FasterWhisperTranscriber:
    """faster-whisper wrapper with lazy model loading.

    Model download happens on first use; failures bubble up so the session can
    degrade to the mock engine and tell the dashboard why. On Apple Silicon the
    default device is the experimental MPS backend; a failed load falls back to
    CPU int8 so a session still starts.
    """

    engine = "faster-whisper"

    def __init__(
        self,
        model: str = "tiny.en",
        *,
        device: str = "auto",
        compute_type: str = "auto",
    ) -> None:
        self.model = model
        self.requested_device = device
        self.requested_compute_type = compute_type
        self.device = resolve_device(device)
        self.compute_type = resolve_compute_type(compute_type, self.device)
        self._model: Any = None
        self._load_lock = asyncio.Lock()

    async def _ensure_model(self) -> Any:
        if self._model is not None:
            return self._model
        async with self._load_lock:
            if self._model is not None:
                return self._model
            self._model = await asyncio.to_thread(self._load)
        return self._model

    def _load(self) -> Any:
        from faster_whisper import WhisperModel

        candidates = [(self.device, self.compute_type)]
        if self.device != "cpu":
            candidates.append(("cpu", "int8"))

        last_error: Exception | None = None
        for device, compute_type in candidates:
            try:
                model = WhisperModel(
                    self.model,
                    device=device,
                    compute_type=compute_type,
                )
            except Exception as exc:  # noqa: BLE001 - try the next backend
                last_error = exc
                log.warning(
                    "faster-whisper load failed for %s on %s/%s: %s",
                    self.model,
                    device,
                    compute_type,
                    exc,
                )
                continue
            if (device, compute_type) != (self.device, self.compute_type):
                log.warning(
                    "faster-whisper fell back to %s/%s for %s",
                    device,
                    compute_type,
                    self.model,
                )
            self.device = device
            self.compute_type = compute_type
            return model

        if last_error is not None:
            raise last_error
        raise RuntimeError(f"could not load faster-whisper model {self.model}")

    async def transcribe(
        self, pcm: np.ndarray, sample_rate: int, language: str | None
    ) -> Transcript:
        model = await self._ensure_model()
        audio = pcm.astype(np.float32) / 32768.0
        if sample_rate != 16_000:
            audio = resample_linear(audio, sample_rate, 16_000)

        def run() -> tuple[str, str | None, tuple[WordTiming, ...]]:
            segments, info = model.transcribe(
                audio,
                beam_size=1,
                language=language,
                vad_filter=False,
                condition_on_previous_text=False,
                word_timestamps=True,
            )
            parts: list[str] = []
            words: list[WordTiming] = []
            for segment in segments:
                parts.append(segment.text.strip())
                for word in getattr(segment, "words", None) or ():
                    text = str(word.word).strip()
                    if not text:
                        continue
                    words.append(
                        WordTiming(
                            text=text,
                            start_ms=round(float(word.start) * 1000),
                            end_ms=round(float(word.end) * 1000),
                        )
                    )
            return " ".join(parts).strip(), getattr(info, "language", None), tuple(words)

        text, detected, words = await asyncio.to_thread(run)
        return Transcript(text=text, language=detected or language, words=words)

    async def close(self) -> None:
        self._model = None
