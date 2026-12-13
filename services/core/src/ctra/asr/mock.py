from __future__ import annotations

import asyncio

import numpy as np

from ctra.asr.base import Transcript

PHRASES: dict[str, tuple[str, ...]] = {
    "en": (
        "Remember to create a follow up task for the latency budget.",
        "Let's lock the vertical slice for Friday and demo the live transcript.",
        "I want the reasoning step to run fully on the local machine.",
        "The dashboard should keep working without any cloud services.",
        "The microphone stream sounds clean, so let's keep this setup.",
    ),
    "de": (
        "Erinnere mich daran, eine Folgeaufgabe für das Latenzbudget zu erstellen.",
        "Lass uns den vertikalen Slice am Freitag festzurren und das Live-Transkript zeigen.",
        "Die Reasoning-Stufe soll vollständig lokal auf diesem Rechner laufen.",
        "Das Dashboard soll auch ohne Cloud-Dienste funktionieren.",
        "Der Mikrofonstream klingt sauber, behalten wir dieses Setup bei.",
    ),
}


def language_key(language: str | None) -> str:
    return "de" if language and language.lower().startswith("de") else "en"


class MockTranscriber:
    """Deterministic stand-in used by tests, CI and machines without whisper.

    Output depends on the configured language and call count, not on audio
    content, which keeps the end-to-end suite stable while still exercising the
    real segmentation and event pipeline. German sessions get German phrases.
    """

    engine = "mock"
    model = "mock-asr-1"
    device = "none"
    compute_type = "none"

    def __init__(self) -> None:
        self._calls = 0

    async def transcribe(
        self, pcm: np.ndarray, sample_rate: int, language: str | None
    ) -> Transcript:
        await asyncio.sleep(0.01)
        key = language_key(language)
        phrases = PHRASES[key]
        text = phrases[self._calls % len(phrases)]
        self._calls += 1
        return Transcript(text=text, language=language or key)

    async def close(self) -> None:
        return None
