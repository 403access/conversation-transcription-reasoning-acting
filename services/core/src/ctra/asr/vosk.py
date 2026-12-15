"""Optional Vosk/Kaldi adapter.

Vosk is an optional extra (``pip install vosk``) with a local model directory;
nothing is downloaded at runtime.
"""

from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path
from typing import Any

import numpy as np

from ctra.asr.base import Transcript, WordTiming, resample_linear
from ctra.asr.catalog import VOSK_ENGINE

log = logging.getLogger(__name__)


class VoskTranscriber:
    engine = VOSK_ENGINE

    def __init__(self, model: str, *, model_dir: Path) -> None:
        self.model = model
        self.model_dir = Path(model_dir)
        self._model: Any = None
        self._lock = asyncio.Lock()

    async def _ensure_model(self) -> Any:
        if self._model is not None:
            return self._model
        async with self._lock:
            if self._model is None:
                self._model = await asyncio.to_thread(self._load)
        return self._model

    def _load(self) -> Any:
        import vosk

        vosk.SetLogLevel(-1)
        return vosk.Model(str(self.model_dir))

    async def transcribe(
        self, pcm: np.ndarray, sample_rate: int, language: str | None
    ) -> Transcript:
        model = await self._ensure_model()
        samples = pcm.astype(np.int16)
        if sample_rate != 16_000:
            samples = (resample_linear(pcm.astype(np.float32), sample_rate, 16_000) * 32768).astype(
                np.int16
            )

        def run() -> tuple[str, tuple[WordTiming, ...]]:
            import vosk

            recognizer = vosk.KaldiRecognizer(model, 16_000)
            recognizer.SetWords(True)
            raw = samples.tobytes()
            if raw:
                recognizer.AcceptWaveform(raw)
            payload = json.loads(recognizer.FinalResult() or "{}")
            words = tuple(
                WordTiming(
                    text=str(item.get("word", "")),
                    start_ms=round(float(item.get("start", 0.0)) * 1000),
                    end_ms=round(float(item.get("end", 0.0)) * 1000),
                )
                for item in payload.get("result") or []
                if item.get("word")
            )
            return str(payload.get("text") or "").strip(), words

        text, words = await asyncio.to_thread(run)
        return Transcript(text=text, language=(language or "en"), words=words)

    async def close(self) -> None:
        self._model = None
