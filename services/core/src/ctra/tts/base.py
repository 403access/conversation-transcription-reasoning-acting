from __future__ import annotations

import io
import wave
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True, slots=True)
class Voice:
    """One locally installed voice."""

    name: str
    language: str | None = None

    def to_dict(self) -> dict[str, str | None]:
        return {"name": self.name, "language": self.language}


@dataclass(slots=True)
class Speech:
    """A synthesized audio buffer ready to be fanned out to clients."""

    audio: bytes
    engine: str
    model: str
    voice: str | None = None
    mime: str = "audio/wav"
    duration_ms: int = 0


class SpeechSynthesizer(Protocol):
    engine: str
    model: str
    voices: list[Voice]

    async def synthesize(
        self,
        text: str,
        *,
        language: str | None = None,
        voice: str | None = None,
    ) -> Speech: ...

    async def close(self) -> None: ...


def wav_duration_ms(audio: bytes) -> int:
    """Read the duration of a RIFF/WAVE buffer without trusting the caller."""
    try:
        with wave.open(io.BytesIO(audio), "rb") as wav:
            frames = wav.getnframes()
            rate = wav.getframerate() or 1
            return int(round(frames / rate * 1000))
    except (wave.Error, EOFError):
        return 0
