from __future__ import annotations

import json
import sys
import types
from pathlib import Path

import numpy as np
import pytest

from ctra.asr.vosk import VoskTranscriber


@pytest.mark.asyncio
async def test_vosk_adapter_uses_local_model_and_returns_words(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: dict[str, object] = {}

    class FakeModel:
        def __init__(self, path: str) -> None:
            calls["model_dir"] = path

    class FakeRecognizer:
        def __init__(self, model: FakeModel, rate: int) -> None:
            calls["rate"] = rate

        def SetWords(self, enabled: bool) -> None:  # noqa: N802 - vosk API
            calls["words_enabled"] = enabled

        def AcceptWaveform(self, raw: bytes) -> bool:  # noqa: N802 - vosk API
            calls["bytes"] = len(raw)
            return True

        def FinalResult(self) -> str:  # noqa: N802 - vosk API
            return json.dumps(
                {
                    "text": "hello world",
                    "result": [
                        {"word": "hello", "start": 0.1, "end": 0.3},
                        {"word": "world", "start": 0.3, "end": 0.5},
                    ],
                }
            )

    fake = types.SimpleNamespace(
        Model=FakeModel,
        KaldiRecognizer=FakeRecognizer,
        SetLogLevel=lambda _level: None,
    )
    monkeypatch.setitem(sys.modules, "vosk", fake)

    transcriber = VoskTranscriber("vosk-model-small-en-us-0.15", model_dir=tmp_path)
    result = await transcriber.transcribe(np.zeros(1600, dtype=np.int16), 16_000, "en")

    assert result.text == "hello world"
    assert result.language == "en"
    assert result.words[0].text == "hello"
    assert result.words[-1].end_ms == 500
    assert calls["model_dir"] == str(tmp_path)
    assert calls["rate"] == 16_000
    assert calls["words_enabled"] is True
    assert calls["bytes"] == 3200
    await transcriber.close()
