from __future__ import annotations

import sys
import types

import pytest

from ctra.asr import faster_whisper as fw


def test_explicit_devices_are_preserved() -> None:
    assert fw.resolve_device("cpu") == "cpu"
    assert fw.resolve_device("cuda") == "cuda"
    assert fw.resolve_device("mps") == "mps"
    assert fw.resolve_device("MPS") == "mps"


def test_auto_prefers_mps_on_apple_silicon(monkeypatch) -> None:
    monkeypatch.setattr(fw.sys, "platform", "darwin")
    monkeypatch.setattr(fw.platform, "machine", lambda: "arm64")

    assert fw.resolve_device("auto") == "mps"


def test_auto_leaves_intel_macs_and_linux_to_ctranslate2(monkeypatch) -> None:
    monkeypatch.setattr(fw.sys, "platform", "darwin")
    monkeypatch.setattr(fw.platform, "machine", lambda: "x86_64")
    assert fw.resolve_device("auto") == "auto"

    monkeypatch.setattr(fw.sys, "platform", "linux")
    monkeypatch.setattr(fw.platform, "machine", lambda: "aarch64")
    assert fw.resolve_device("auto") == "auto"


def test_compute_type_defaults_follow_the_device() -> None:
    assert fw.resolve_compute_type("auto", "mps") == "float16"
    assert fw.resolve_compute_type("auto", "cuda") == "float16"
    assert fw.resolve_compute_type("auto", "cpu") == "int8"
    assert fw.resolve_compute_type("int8_float16", "mps") == "int8_float16"


def test_word_timestamps_default_to_mps_only() -> None:
    assert fw.resolve_word_timestamps(None, "mps") is True
    assert fw.resolve_word_timestamps(None, "cuda") is False
    assert fw.resolve_word_timestamps(None, "cpu") is False
    assert fw.resolve_word_timestamps(True, "cpu") is True
    assert fw.resolve_word_timestamps(False, "mps") is False


def test_decode_falls_back_to_cpu_and_relaxes_word_timestamps(monkeypatch) -> None:
    import asyncio

    import numpy as np

    class FakeInfo:
        language = "en"

    class FakeSegment:
        text = "hello"
        words: tuple = ()

    class FakeModel:
        def __init__(self, fail: bool) -> None:
            self.fail = fail

        def transcribe(self, *args, **kwargs):
            if self.fail:
                raise RuntimeError("MPS decode failed")
            return [FakeSegment()], FakeInfo()

    loads: list[str] = []

    def fake_load(self):
        loads.append(self.device)
        return FakeModel(fail=False)

    monkeypatch.setattr(fw.FasterWhisperTranscriber, "_load", fake_load)
    transcriber = fw.FasterWhisperTranscriber(
        "base", device="mps", compute_type="float16"
    )
    assert transcriber.word_timestamps is True
    transcriber._model = FakeModel(fail=True)

    result = asyncio.run(
        transcriber.transcribe(np.zeros(16_000, dtype=np.int16), 16_000, "en")
    )

    assert result.text == "hello"
    assert transcriber.device == "cpu"
    assert transcriber.compute_type == "int8"
    assert transcriber.word_timestamps is False
    assert loads == ["cpu"]



def test_load_falls_back_to_cpu_when_mps_is_unavailable(monkeypatch) -> None:
    calls: list[tuple[str, str]] = []

    class FakeWhisperModel:
        def __init__(self, model: str, *, device: str, compute_type: str) -> None:
            calls.append((device, compute_type))
            if device == "mps":
                raise RuntimeError("MPS is not available")

    module = types.ModuleType("faster_whisper")
    module.WhisperModel = FakeWhisperModel  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "faster_whisper", module)

    transcriber = fw.FasterWhisperTranscriber("base", device="mps", compute_type="float16")
    model = transcriber._load()

    assert isinstance(model, FakeWhisperModel)
    assert calls == [("mps", "float16"), ("cpu", "int8")]
    assert transcriber.device == "cpu"
    assert transcriber.compute_type == "int8"


def test_load_reports_the_last_failure(monkeypatch) -> None:
    class FailingWhisperModel:
        def __init__(self, model: str, *, device: str, compute_type: str) -> None:
            raise RuntimeError(f"cannot load on {device}")

    module = types.ModuleType("faster_whisper")
    module.WhisperModel = FailingWhisperModel  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "faster_whisper", module)

    transcriber = fw.FasterWhisperTranscriber("base", device="mps")

    with pytest.raises(RuntimeError, match="cannot load on cpu"):
        transcriber._load()
