"""Optional Cohere Transcribe 14-language adapter through sherpa-onnx.

The model is an optional local download; nothing is downloaded at runtime.
It uses the existing ``stt-sherpa`` extra (ONNX Runtime via sherpa-onnx) and
supports German as one of its 14 languages.
"""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from typing import Any

import numpy as np

from ctra.asr.base import Transcript, resample_linear
from ctra.asr.catalog import COHERE_ENGINE, COHERE_MODEL, COHERE_MODEL_FILES

log = logging.getLogger(__name__)


class CohereTranscriber:
    engine = COHERE_ENGINE
    model = COHERE_MODEL
    device = "cpu"
    compute_type = "int8"

    def __init__(
        self,
        model_dir: Path,
        *,
        num_threads: int = 4,
        sample_rate: int = 16_000,
        default_language: str = "en",
    ) -> None:
        self.model_dir = Path(model_dir)
        self.num_threads = max(1, num_threads)
        self.sample_rate = sample_rate
        self.default_language = default_language
        self._recognizer: Any = None
        self._load_lock = asyncio.Lock()

    async def _ensure_recognizer(self) -> Any:
        if self._recognizer is not None:
            return self._recognizer
        async with self._load_lock:
            if self._recognizer is None:
                self._recognizer = await asyncio.to_thread(self._load)
        return self._recognizer

    def _load(self) -> Any:
        missing = [name for name in COHERE_MODEL_FILES if not (self.model_dir / name).is_file()]
        if missing:
            raise FileNotFoundError(
                f"Cohere Transcribe model is incomplete in {self.model_dir}: {', '.join(missing)}"
            )

        import sherpa_onnx

        recognizer = sherpa_onnx.OfflineRecognizer.from_cohere_transcribe(
            encoder=str(self.model_dir / "encoder.int8.onnx"),
            decoder=str(self.model_dir / "decoder.int8.onnx"),
            tokens=str(self.model_dir / "tokens.txt"),
            num_threads=self.num_threads,
            language=self.default_language,
            use_punct=True,
            use_itn=True,
        )
        log.info(
            "loaded sherpa-onnx %s from %s (threads=%d)",
            COHERE_MODEL,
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
        language_code = (language or self.default_language).split("-", 1)[0]

        def run() -> str:
            stream = recognizer.create_stream()
            if stream.has_option("language"):
                stream.set_option("language", language_code)
            stream.accept_waveform(self.sample_rate, audio)
            recognizer.decode_stream(stream)
            return str(stream.result.text).strip()

        text = await asyncio.to_thread(run)
        return Transcript(text=text, language=language_code, words=())

    async def close(self) -> None:
        self._recognizer = None
