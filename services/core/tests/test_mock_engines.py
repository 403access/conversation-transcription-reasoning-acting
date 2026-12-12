from __future__ import annotations

import asyncio

import numpy as np

from ctra.asr.mock import MockTranscriber
from ctra.llm.mock import MockReasoner


def test_mock_transcriber_switches_to_german() -> None:
    transcriber = MockTranscriber()
    result = asyncio.run(transcriber.transcribe(np.zeros(1600, dtype=np.int16), 16_000, "de"))
    assert result.language == "de"
    assert result.text.startswith("Erinnere")


def test_mock_transcriber_defaults_to_english() -> None:
    transcriber = MockTranscriber()
    result = asyncio.run(transcriber.transcribe(np.zeros(1600, dtype=np.int16), 16_000, None))
    assert result.language == "en"
    assert result.text.startswith("Remember")


def test_mock_reasoner_replies_in_german() -> None:
    async def collect() -> str:
        messages = [
            {
                "role": "user",
                "content": (
                    "[0.0s] Erinnere mich an die Aufgabe.\n\n"
                    "Response language: de\n\n"
                    "What matters now, and what should happen next?"
                ),
            }
        ]
        chunks = [chunk async for chunk in MockReasoner().stream_chat(messages)]
        return "".join(chunks)

    raw = asyncio.run(collect())
    assert "Unterhaltung bleibt lokal" in raw
    assert "Folgeaufgabe" in raw
    assert "Kernpunkt" in raw
