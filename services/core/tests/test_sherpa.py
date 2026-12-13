from __future__ import annotations

import asyncio
import sys
import types
from pathlib import Path

import numpy as np

from ctra.asr.catalog import (
    MOCK_ENGINE,
    SHERPA_ENGINE,
    SHERPA_MODEL,
    SHERPA_MODEL_FILES,
    model_available,
)
from ctra.asr.sherpa import SherpaTranscriber
from ctra.config import Settings
from ctra.engines import detect_engines


def _write_model_files(directory: Path) -> None:
    directory.mkdir(parents=True)
    for name in SHERPA_MODEL_FILES:
        (directory / name).write_bytes(b"fake")


def test_sherpa_transcriber_uses_nemo_transducer(monkeypatch, tmp_path: Path) -> None:
    model_dir = tmp_path / "model"
    _write_model_files(model_dir)
    calls: dict[str, object] = {}

    class FakeStream:
        class Result:
            text = " hello from parakeet "
            tokens = [" hello", " from", " parakeet"]
            timestamps = [0.1, 0.3, 0.5]
            durations = [0.15, 0.15, 0.2]

        result = Result()

        def accept_waveform(self, sample_rate: int, audio: np.ndarray) -> None:
            calls["sample_rate"] = sample_rate
            calls["samples"] = len(audio)

    class FakeRecognizer:
        def create_stream(self) -> FakeStream:
            return FakeStream()

        def decode_stream(self, stream: FakeStream) -> None:
            calls["decoded"] = True

    class FakeOfflineRecognizer:
        @staticmethod
        def from_transducer(**kwargs: object) -> FakeRecognizer:
            calls["kwargs"] = kwargs
            return FakeRecognizer()

    monkeypatch.setitem(
        sys.modules,
        "sherpa_onnx",
        types.SimpleNamespace(OfflineRecognizer=FakeOfflineRecognizer),
    )

    transcriber = SherpaTranscriber(model_dir, num_threads=3)
    result = asyncio.run(transcriber.transcribe(np.zeros(1600, dtype=np.int16), 16_000, "de"))

    assert result.text == "hello from parakeet"
    assert result.language == "de"
    assert [(word.text, word.start_ms, word.end_ms) for word in result.words] == [
        ("hello", 100, 250),
        ("from", 300, 450),
        ("parakeet", 500, 700),
    ]
    assert transcriber.engine == SHERPA_ENGINE
    assert transcriber.model == SHERPA_MODEL
    kwargs = calls["kwargs"]
    assert isinstance(kwargs, dict)
    assert kwargs["model_type"] == "nemo_transducer"
    assert kwargs["num_threads"] == 3
    assert kwargs["provider"] == "cpu"
    assert calls["decoded"] is True


def test_sherpa_detection_requires_the_model_files(tmp_path: Path) -> None:
    assert model_available(tmp_path / "missing") is False
    _write_model_files(tmp_path / "model")
    assert model_available(tmp_path / "model") is True


def test_detection_selects_sherpa_when_requested(monkeypatch, tmp_path: Path) -> None:
    model_dir = tmp_path / "model"
    _write_model_files(model_dir)
    monkeypatch.setattr(
        "ctra.engines._module_available",
        lambda name: name == "sherpa_onnx",
    )

    status = asyncio.run(
        detect_engines(
            Settings(
                data_dir=tmp_path,
                asr_engine=SHERPA_ENGINE,
                sherpa_model_dir=model_dir,
                llm_engine="mock",
                tts_engine="mock",
            )
        )
    )

    assert status.asr_engine == SHERPA_ENGINE
    assert status.asr_model == SHERPA_MODEL
    assert SHERPA_ENGINE in status.asr_available
    assert MOCK_ENGINE in status.asr_available


def test_detection_falls_back_when_sherpa_model_is_missing(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setattr(
        "ctra.engines._module_available",
        lambda name: name == "sherpa_onnx",
    )

    status = asyncio.run(
        detect_engines(
            Settings(
                data_dir=tmp_path,
                asr_engine=SHERPA_ENGINE,
                llm_engine="mock",
                tts_engine="mock",
            )
        )
    )

    assert status.asr_engine == "mock"
    assert any("Parakeet model is missing" in note for note in status.notes)


def test_catalog_exposes_the_parakeet_model(client) -> None:
    body = client.get("/api/models").json()

    assert SHERPA_MODEL in body["asr_models"]
    assert SHERPA_ENGINE in body["asr_engines"]
    assert body["asr_model_options"][SHERPA_ENGINE] == [SHERPA_MODEL]
    assert "mock-asr-1" not in body["asr_models"]


def test_preview_reports_a_missing_sherpa_model(client) -> None:
    engines = client.app.state.engines
    response = client.post(
        "/api/models/transcribe",
        params={"model": SHERPA_MODEL, "engine": SHERPA_ENGINE},
        content=b"\x00\x00" * 16_000,
        headers={"Content-Type": "application/octet-stream"},
    )
    if SHERPA_ENGINE in engines.asr_available:
        assert response.status_code == 200
    else:
        assert response.status_code == 400
        assert "models-sherpa" in response.json()["detail"]


def test_session_settings_normalise_the_sherpa_model(client, tmp_path: Path) -> None:
    engines = client.app.state.engines
    engines.asr_available = ("mock", SHERPA_ENGINE)
    engines.asr_model_dir = tmp_path
    engines.asr_model = SHERPA_MODEL
    engines.asr_num_threads = 2
    session = client.post("/api/sessions", json={"title": "sherpa"}).json()

    with client.websocket_connect(f"/ws/{session['id']}") as websocket:
        websocket.receive_json()
        websocket.receive_json()
        websocket.receive_json()
        websocket.send_json(
            {
                "type": "control.update_settings",
                "settings": {"asr_engine": SHERPA_ENGINE, "asr_model": "base"},
            }
        )
        for _ in range(20):
            message = websocket.receive_json()
            if message["type"] == "session.settings":
                break
        else:  # pragma: no cover - defensive
            raise AssertionError("no session.settings event")

    assert message["settings"]["asr_engine"] == SHERPA_ENGINE
    assert message["settings"]["asr_model"] == SHERPA_MODEL
    assert message["engines"]["asr"]["engine"] == SHERPA_ENGINE
    assert message["engines"]["asr"]["model"] == SHERPA_MODEL
