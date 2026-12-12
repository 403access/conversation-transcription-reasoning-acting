from __future__ import annotations

import asyncio

import numpy as np

from ctra.asr.base import Transcript

PHRASES = (
    "Remember to create a follow up task for the latency budget.",
    "Let's lock the vertical slice for Friday and demo the live transcript.",
    "I want the reasoning step to run fully on the local machine.",
    "The dashboard should keep working without any cloud services.",
    "The microphone stream sounds clean, so let's keep this setup.",
)


class MockTranscriber:
    """Deterministic stand-in used by tests, CI and machines without whisper.

    Output depends only on the call count, not on audio content, which keeps the
    end-to-end suite stable while still exercising the real segmentation and
    event pipeline.
    """

    engine = "mock"
    model = "mock-asr-1"

    def __init__(self) -> None:
        self._calls = 0

    async def transcribe(
        self, pcm: np.ndarray, sample_rate: int, language: str | None
    ) -> Transcript:
        await asyncio.sleep(0.01)
        text = PHRASES[self._calls % len(PHRASES)]
        self._calls += 1
        return Transcript(text=text, language=language or "en")

    async def close(self) -> None:
        return None
