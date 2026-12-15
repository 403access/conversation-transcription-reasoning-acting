from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Protocol

import numpy as np


@dataclass(slots=True)
class WordTiming:
    """One word and its span relative to the transcribed utterance."""

    text: str
    start_ms: int
    end_ms: int


@dataclass(slots=True)
class Transcript:
    text: str
    language: str | None = None
    words: tuple[WordTiming, ...] = ()
    # Time spent waiting for a shared model's decode slot, when pooled.
    wait_ms: int | None = None
    # Ensemble candidate outcomes, when produced by a multi-model transcriber.
    candidates: tuple[dict[str, object], ...] = ()
    fusion: str | None = None


@dataclass(slots=True)
class StreamEvent:
    """One volatile or final result from a streaming recognizer."""

    kind: str  # "partial" | "final"
    text: str
    language: str | None
    start_ms: int
    end_ms: int
    latency_ms: int = 0


class Transcriber(Protocol):
    engine: str
    model: str

    async def transcribe(
        self, pcm: np.ndarray, sample_rate: int, language: str | None
    ) -> Transcript: ...

    async def close(self) -> None: ...


class StreamingTranscriber(Transcriber, Protocol):
    """Optional extension: continuous audio in, partial/final events out."""

    supports_streaming: bool

    async def start_stream(self, language: str | None = None) -> None: ...

    async def feed_stream(self, pcm: np.ndarray, sample_rate: int) -> None: ...

    async def stop_stream(self) -> None: ...

    def stream_events(self) -> AsyncIterator[StreamEvent]: ...


def resample_linear(samples: np.ndarray, source: int, target: int) -> np.ndarray:
    """Cheap linear resampler for the 16 kHz ASR boundary."""
    if source == target or samples.size == 0:
        return samples
    duration = samples.size / source
    target_size = int(duration * target)
    positions = np.linspace(0, samples.size - 1, target_size, dtype=np.float32)
    return np.interp(positions, np.arange(samples.size), samples).astype(np.float32)
