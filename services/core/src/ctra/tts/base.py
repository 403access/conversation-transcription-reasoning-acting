from __future__ import annotations

import io
import re
import wave
from dataclasses import dataclass
from typing import Protocol

_SENTENCE_SPLIT = re.compile(r"(?<=[.!?…])\s+")


def split_speech(text: str, max_chars: int) -> list[str]:
    """Split a reply into synthesis chunks at sentence boundaries.

    Short replies stay in one chunk. Long sentences are split at word
    boundaries so no chunk exceeds ``max_chars`` (unless a single word does).
    The result preserves the original word order and spacing when joined.
    """
    clean = " ".join(str(text).split()).strip()
    if not clean:
        return []
    limit = max(1, int(max_chars))
    if len(clean) <= limit:
        return [clean]

    chunks: list[str] = []
    current = ""
    for sentence in (part.strip() for part in _SENTENCE_SPLIT.split(clean)):
        if not sentence:
            continue
        if len(sentence) > limit:
            if current:
                chunks.append(current)
                current = ""
            chunks.extend(_split_long(sentence, limit))
            continue
        candidate = f"{current} {sentence}".strip()
        if current and len(candidate) > limit:
            chunks.append(current)
            current = sentence
        else:
            current = candidate
    if current:
        chunks.append(current)
    return chunks or [clean]


def _split_long(sentence: str, limit: int) -> list[str]:
    chunks: list[str] = []
    current = ""
    for word in sentence.split():
        candidate = f"{current} {word}".strip()
        if current and len(candidate) > limit:
            chunks.append(current)
            current = word
        else:
            current = candidate
    if current:
        chunks.append(current)
    return chunks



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
