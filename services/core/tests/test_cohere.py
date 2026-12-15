from __future__ import annotations

import sys
import types
from pathlib import Path

import numpy as np
import pytest

from ctra.asr.catalog import COHERE_MODEL, COHERE_MODEL_FILES
from ctra.asr.cohere import CohereTranscriber


@pytest.mark.asyncio
async def test_cohere_adapter_uses_local_model_and_language(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for name in COHERE_MODEL_FILES:
        (tmp_path / name).write_bytes(b"model")
    calls: dict[str, object] = {}

    class FakeStream:
        def __init__(self) -> None:
            self.result = types.SimpleNamespace(text="Guten Morgen")

        def has_option(self, name: str) -> bool:
            calls["option_checked"] = name
            return name == "language"

        def set_option(self, name: str, value: str) -> None:
            calls["language"] = (name, value)

        def accept_waveform(self, rate: int, samples: np.ndarray) -> None:
            calls["rate"] = rate
            calls["samples"] = len(samples)

    class FakeRecognizer:
        def create_stream(self) -> FakeStream:
            return FakeStream()

        def decode_stream(self, stream: FakeStream) -> None:
            calls["decoded"] = True

    class FakeOfflineRecognizer:
        @staticmethod
        def from_cohere_transcribe(**kwargs: object) -> FakeRecognizer:
            calls["kwargs"] = kwargs
            return FakeRecognizer()

    monkeypatch.setitem(
        sys.modules,
        "sherpa_onnx",
        types.SimpleNamespace(OfflineRecognizer=FakeOfflineRecognizer),
    )
    transcriber = CohereTranscriber(tmp_path, num_threads=2, sample_rate=16_000)
    result = await transcriber.transcribe(np.zeros(800, dtype=np.int16), 16_000, "de")

    assert transcriber.engine == "cohere-transcribe"
    assert transcriber.model == COHERE_MODEL
    assert result.text == "Guten Morgen"
    assert result.language == "de"
    assert result.words == ()
    assert calls["language"] == ("language", "de")
    assert calls["rate"] == 16_000
    assert calls["samples"] == 800
    assert calls["decoded"] is True
    kwargs = calls["kwargs"]
    assert isinstance(kwargs, dict)
    assert kwargs["encoder"] == str(tmp_path / "encoder.int8.onnx")
    assert kwargs["decoder"] == str(tmp_path / "decoder.int8.onnx")
    assert kwargs["tokens"] == str(tmp_path / "tokens.txt")
    assert kwargs["num_threads"] == 2
    await transcriber.close()
