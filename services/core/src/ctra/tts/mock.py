from __future__ import annotations

import hashlib
import io
import math
import struct
import wave

from ctra.tts.base import Speech, Voice, wav_duration_ms

SAMPLE_RATE = 22_050
MAX_MS = 6_000
WORD_MS = 110
GAP_MS = 45


class MockSpeechSynthesizer:
    """Deterministic tone sequence used by tests, CI and voice-less machines.

    The mock does not pretend to be speech: it renders one short, quiet tone per
    word so the UI and protocol can be exercised without downloading a model or
    depending on an OS voice. Its duration scales with the text, which lets tests
    assert that long replies produce longer audio.
    """

    engine = "mock"
    model = "mock-tts-1"
    voices = [Voice(name="mock", language=None)]

    async def synthesize(
        self,
        text: str,
        *,
        language: str | None = None,
        voice: str | None = None,
    ) -> Speech:
        clean = " ".join(text.split()).strip()
        words = clean.split()
        if not words:
            words = ["silence"]

        limit = max(1, MAX_MS // (WORD_MS + GAP_MS))
        words = words[:limit]
        seed = hashlib.sha256(clean.encode("utf-8")).digest()
        frames = bytearray()

        for index, _word in enumerate(words):
            frequency = 150 + seed[index % len(seed)] % 110 + (index % 4) * 10
            frames.extend(_tone(frequency, WORD_MS, amplitude=0.055))
            if index < len(words) - 1:
                frames.extend(_tone(0, GAP_MS, amplitude=0.0))

        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(SAMPLE_RATE)
            wav.writeframes(bytes(frames))

        audio = buffer.getvalue()
        return Speech(
            audio=audio,
            engine=self.engine,
            model=self.model,
            voice=voice or "mock",
            duration_ms=wav_duration_ms(audio),
        )

    async def close(self) -> None:
        return None


def _tone(frequency: float, duration_ms: int, *, amplitude: float) -> bytes:
    count = max(1, int(SAMPLE_RATE * duration_ms / 1000))
    fade = max(1, int(SAMPLE_RATE * 0.008))
    frames = bytearray()
    for index in range(count):
        envelope = min(1.0, index / fade, (count - index) / fade)
        if frequency <= 0:
            sample = 0
        else:
            sample = int(
                32767
                * amplitude
                * envelope
                * math.sin(2 * math.pi * frequency * index / SAMPLE_RATE)
            )
        frames.extend(struct.pack("<h", sample))
    return bytes(frames)
