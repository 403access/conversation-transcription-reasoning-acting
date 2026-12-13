from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from typing import Any

import numpy as np

from ctra.asr.base import Transcript, resample_linear
from ctra.asr.catalog import (
    SHERPA_ENGINE,
    SHERPA_MODEL,
    SHERPA_MODEL_FILES,
)

log = logging.getLogger(__name__)


class SherpaTranscriber:
    """NVIDIA Parakeet TDT v3 through sherpa-onnx (CPU, int8 ONNX).

    The model is an optional download; detection only reports this engine when
    every file in ``SHERPA_MODEL_FILES`` exists.
    """

    engine = SHERPA_ENGINE
    model = SHERPA_MODEL
    device = "cpu"
    compute_type = "int8"

    def __init__(
        self,
        model_dir: Path,
        *,
        num_threads: int = 4,
        sample_rate: int = 16_000,
    ) -> None:
        self.model_dir = model_dir
        self.num_threads = max(1, num_threads)
        self.sample_rate = sample_rate
        self._recognizer: Any = None
        self._load_lock = asyncio.Lock()

    async def _ensure_recognizer(self) -> Any:
        if self._recognizer is not None:
            return self._recognizer
        async with self._load_lock:
            if self._recognizer is not None:
                return self._recognizer
            self._recognizer = await asyncio.to_thread(self._load)
        return self._recognizer

    def _load(self) -> Any:
        missing = [name for name in SHERPA_MODEL_FILES if not (self.model_dir / name).is_file()]
        if missing:
            raise FileNotFoundError(
                f"Parakeet model is incomplete in {self.model_dir}: {', '.join(missing)}"
            )

        import sherpa_onnx

        recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
            encoder=str(self.model_dir / "encoder.int8.onnx"),
            decoder=str(self.model_dir / "decoder.int8.onnx"),
            joiner=str(self.model_dir / "joiner.int8.onnx"),
            tokens=str(self.model_dir / "tokens.txt"),
            num_threads=self.num_threads,
            sample_rate=self.sample_rate,
            decoding_method="greedy_search",
            model_type="nemo_transducer",
            provider="cpu",
        )
        log.info(
            "loaded sherpa-onnx %s from %s (threads=%d)",
            SHERPA_MODEL,
            self.model_dir,
            self.num_threads,
        )
        return recognizer

    async def transcribe(
        self, pcm: np.ndarray, sample_rate: int, language: str | None
    ) -> Transcript:
        recognizer = await self._ensure_recognizer()
        audio = pcm.astype(np.float32) / 32768.0
        if sample_rate != self.sample_rate:
            audio = resample_linear(audio, sample_rate, self.sample_rate)

        def run() -> str:
            stream = recognizer.create_stream()
            stream.accept_waveform(self.sample_rate, audio)
            recognizer.decode_stream(stream)
            return str(stream.result.text).strip()

        text = await asyncio.to_thread(run)
        # Parakeet TDT v3 detects the language internally but does not expose it
        # on the stream result, so keep the session language as the best label.
        return Transcript(text=text, language=language)

    async def close(self) -> None:
        self._recognizer = None
