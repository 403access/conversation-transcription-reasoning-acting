from __future__ import annotations

import asyncio
from pathlib import Path

import ctra.engines as engines
from ctra.config import Settings


def status_for(tmp_path: Path, **overrides):
    settings = Settings(
        data_dir=tmp_path,
        asr_engine="auto",
        llm_engine="mock",
        tts_engine="mock",
        sherpa_model_dir=tmp_path,
        **overrides,
    )
    return asyncio.run(engines.detect_engines(settings))


def test_default_auto_prefers_faster_whisper(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setattr(engines, "_module_available", lambda name: True)
    monkeypatch.setattr(engines, "model_available", lambda path: True)
    monkeypatch.setattr(engines, "apple_binary", lambda: None)

    status = status_for(tmp_path)

    assert status.asr_engine == "faster-whisper"


def test_pinned_language_prefers_apple_when_helper_exists(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setattr(engines, "_module_available", lambda name: True)
    monkeypatch.setattr(engines, "model_available", lambda path: True)
    monkeypatch.setattr(engines, "apple_binary", lambda: Path("/tmp/ctra-asr"))
    monkeypatch.setattr(engines.sys, "platform", "darwin")

    status = status_for(tmp_path, asr_language="en")

    assert status.asr_engine == "apple-speech"
    assert any("Apple Speech" in note for note in status.notes)


def test_explicit_whisper_preference_wins_over_apple(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setattr(engines, "_module_available", lambda name: True)
    monkeypatch.setattr(engines, "model_available", lambda path: True)
    monkeypatch.setattr(engines, "apple_binary", lambda: Path("/tmp/ctra-asr"))
    monkeypatch.setattr(engines.sys, "platform", "darwin")

    status = status_for(tmp_path, asr_language="en", asr_prefer="faster-whisper")

    assert status.asr_engine == "faster-whisper"


def test_prefer_parakeet_selects_sherpa(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setattr(engines, "_module_available", lambda name: True)
    monkeypatch.setattr(engines, "model_available", lambda path: True)

    status = status_for(tmp_path, asr_prefer="sherpa-onnx")

    assert status.asr_engine == "sherpa-onnx"
    assert any("CTRA_ASR_PREFER" in note for note in status.notes)


def test_prefer_parakeet_falls_back_when_unavailable(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setattr(
        engines,
        "_module_available",
        lambda name: name != "sherpa_onnx",
    )
    monkeypatch.setattr(engines, "model_available", lambda path: False)

    status = status_for(tmp_path, asr_prefer="sherpa-onnx")

    assert status.asr_engine == "faster-whisper"
