"""Generate the looped WAV used as Chromium's fake microphone in e2e tests.

The audio content is a speech-like modulated tone; tests run with the mock ASR
engine, so what matters is that energy alternates with silence and produces
utterance boundaries. Committed output: fixtures/speech-loop.wav.
"""

from __future__ import annotations

import math
import struct
import wave
from pathlib import Path

RATE = 16_000
SPEECH_SECONDS = 1.2
SILENCE_SECONDS = 0.9
CYCLES = 3


def speech_frame(index: int, total: int) -> int:
    t = index / RATE
    envelope = math.sin(math.pi * index / total) ** 0.6
    value = 0.32 * math.sin(2 * math.pi * 180 * t) + 0.14 * math.sin(2 * math.pi * 360 * t)
    value *= envelope
    return max(-32768, min(32767, int(value * 32767)))


def main() -> None:
    speech = [speech_frame(i, int(RATE * SPEECH_SECONDS)) for i in range(int(RATE * SPEECH_SECONDS))]
    silence = [0] * int(RATE * SILENCE_SECONDS)
    frames: list[int] = []
    for _ in range(CYCLES):
        frames.extend(speech)
        frames.extend(silence)

    output = Path(__file__).resolve().parent.parent / "fixtures" / "speech-loop.wav"
    output.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(output), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(RATE)
        handle.writeframes(b"".join(struct.pack("<h", sample) for sample in frames))

    print(f"wrote {output} ({len(frames) / RATE:.1f}s)")


if __name__ == "__main__":
    main()
