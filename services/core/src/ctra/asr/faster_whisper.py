from __future__ import annotations

import asyncio
import logging
from typing import Any

import numpy as np

from ctra.asr.base import Transcript

log = logging.getLogger(__name__)


class FasterWhisperTranscriber:
    """faster-whisper wrapper with lazy model loading.

    Model download happens on first use; failures bubble up so the session can
    degrade to the mock engine and tell the dashboard why.
    """

    engine = "faster-whisper"

    def __init__(
        self,
        model: str = "tiny.en",
        *,
        device: str = "auto",
        compute_type: str = "int8",
    ) -> None:
        self.model = model
        self._device = device
        self._compute_type = compute_type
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

        try:
            return WhisperModel(self.model, device=self._device, compute_type=self._compute_type)
        except Exception:
            log.exception("GPU/auto load failed for %s, retrying on CPU", self.model)
            return WhisperModel(self.model, device="cpu", compute_type="int8")

    async def transcribe(
        self, pcm: np.ndarray, sample_rate: int, language: str | None
    ) -> Transcript:
        model = await self._ensure_model()
        audio = pcm.astype(np.float32) / 32768.0
        if sample_rate != 16_000:
            audio = _resample_linear(audio, sample_rate, 16_000)

        def run() -> tuple[str, str | None]:
            segments, info = model.transcribe(
                audio,
                beam_size=1,
                language=language,
                vad_filter=False,
                condition_on_previous_text=False,
            )
            text = " ".join(segment.text.strip() for segment in segments).strip()
            return text, getattr(info, "language", None)

        text, detected = await asyncio.to_thread(run)
        return Transcript(text=text, language=detected or language)

    async def close(self) -> None:
        self._model = None


def _resample_linear(samples: np.ndarray, source: int, target: int) -> np.ndarray:
    if source == target or samples.size == 0:
        return samples
    duration = samples.size / source
    target_size = int(duration * target)
    positions = np.linspace(0, samples.size - 1, target_size, dtype=np.float32)
    return np.interp(positions, np.arange(samples.size), samples).astype(np.float32)
