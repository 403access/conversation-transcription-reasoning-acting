from __future__ import annotations

import json
import os
import time
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from ctra.benchmark import word_error_rate
from ctra.recordings import (
    HEADER_SIZE,
    AudioRecorder,
    RecordingLimitError,
    enforce_recording_retention,
    incremental_peaks,
    pcm_byte_offset,
    read_pcm_range,
    recording_dir,
    recording_info,
    recording_path,
)
from tests.audio import pcm_silence, pcm_tone


def stream_one_utterance(client: TestClient, session_id: str) -> dict:
    with client.websocket_connect(f"/ws/{session_id}") as websocket:
        websocket.receive_json()  # snapshot
        websocket.receive_json()  # state
        websocket.send_bytes(pcm_tone(1000))
        websocket.send_bytes(pcm_silence(900))
        for _ in range(80):
            message = websocket.receive_json()
            if message["type"] == "utterance.final":
                return message["utterance"]
    raise AssertionError("no utterance.final received")


def test_recorded_audio_is_written_and_served_as_wav(client: TestClient) -> None:
    session = client.post("/api/sessions", json={"title": "recording"}).json()
    stream_one_utterance(client, session["id"])

    data_dir: Path = client.app.state.settings.data_dir
    path = recording_path(data_dir, session["id"])
    expected = len(pcm_tone(1000)) + len(pcm_silence(900))
    assert path.exists()
    assert path.stat().st_size == expected

    detail = client.get(f"/api/sessions/{session['id']}").json()
    audio = detail["audio"]
    assert audio["available"] is True
    assert audio["duration_ms"] == round(expected / 32_000 * 1000)
    assert audio["url"] == f"/api/sessions/{session['id']}/audio"

    info = client.get(f"/api/sessions/{session['id']}/audio/info").json()
    assert info["size_bytes"] == expected
    assert info["sample_rate"] == 16_000

    wav = client.get(f"/api/sessions/{session['id']}/audio")
    assert wav.status_code == 200
    assert wav.headers["content-type"].startswith("audio/wav")
    assert wav.headers["accept-ranges"] == "bytes"
    assert int(wav.headers["content-length"]) == HEADER_SIZE + expected
    assert wav.content.startswith(b"RIFF")
    assert wav.content[HEADER_SIZE:] == pcm_tone(1000) + pcm_silence(900)

    ranged = client.get(f"/api/sessions/{session['id']}/audio", headers={"Range": "bytes=0-43"})
    assert ranged.status_code == 206
    assert ranged.headers["content-range"] == f"bytes 0-43/{HEADER_SIZE + expected}"
    assert ranged.content == wav.content[:44]

    download = client.get(f"/api/sessions/{session['id']}/audio?download=true")
    assert "attachment" in download.headers["content-disposition"]

    assert client.delete(f"/api/sessions/{session['id']}").status_code == 204
    assert not path.exists()


def test_audio_clip_serves_a_word_sized_wav(client: TestClient) -> None:
    session = client.post("/api/sessions", json={"title": "clips"}).json()
    utterance = stream_one_utterance(client, session["id"])

    assert utterance["words"]
    word = utterance["words"][0]
    assert word["start_ms"] >= utterance["start_ms"]
    assert word["end_ms"] <= utterance["end_ms"]

    response = client.get(
        f"/api/sessions/{session['id']}/audio/clip",
        params={"start_ms": word["start_ms"], "end_ms": word["end_ms"]},
    )
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("audio/wav")
    assert response.headers["cache-control"] == "no-store"
    assert response.content.startswith(b"RIFF")
    expected = pcm_byte_offset(word["end_ms"]) - pcm_byte_offset(word["start_ms"])
    assert len(response.content) == HEADER_SIZE + expected

    assert (
        client.get(
            f"/api/sessions/{session['id']}/audio/clip",
            params={"start_ms": 100, "end_ms": 100},
        ).status_code
        == 400
    )
    assert (
        client.get(
            f"/api/sessions/{session['id']}/audio/clip",
            params={"start_ms": 0, "end_ms": 20_000},
        ).status_code
        == 400
    )
    assert (
        client.get(
            f"/api/sessions/{session['id']}/audio/clip",
            params={"start_ms": 60_000, "end_ms": 60_100},
        ).status_code
        == 400
    )


def test_pcm_range_helpers(tmp_path: Path) -> None:
    path = tmp_path / "clip.pcm"
    path.write_bytes(pcm_tone(20))

    assert pcm_byte_offset(0) == 0
    assert pcm_byte_offset(1) == 32
    assert pcm_byte_offset(-10) == 0
    assert read_pcm_range(path, 0, 64) == pcm_tone(20)[:64]
    assert read_pcm_range(path, 0, 10_000) == pcm_tone(20)
    assert read_pcm_range(path, 10_000, 20_000) == b""


def test_recorded_audio_waveform_peaks(client: TestClient) -> None:
    session = client.post("/api/sessions", json={"title": "waveform"}).json()
    stream_one_utterance(client, session["id"])

    size = len(pcm_tone(1000)) + len(pcm_silence(900))
    response = client.get(f"/api/sessions/{session['id']}/audio/peaks?buckets=40")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    payload = response.json()
    assert payload["available"] is True
    assert payload["buckets"] == 40
    assert payload["duration_ms"] == round(size / 32_000 * 1000)
    assert payload["sample_rate"] == 16_000
    assert len(payload["peaks"]) == 40
    assert all(0.0 <= peak <= 1.0 for peak in payload["peaks"])
    # One second of tone followed by 0.9 s of silence: the wave must show both.
    assert max(payload["peaks"][:16]) > 0.1
    assert max(payload["peaks"][-16:]) == 0.0


def test_waveform_peaks_can_target_one_timeline_range(client: TestClient) -> None:
    session = client.post("/api/sessions", json={"title": "waveform range"}).json()
    stream_one_utterance(client, session["id"])

    tone = client.get(
        f"/api/sessions/{session['id']}/audio/peaks",
        params={"buckets": 40, "start_ms": 100, "end_ms": 900},
    )
    assert tone.status_code == 200
    tone_payload = tone.json()
    assert len(tone_payload["peaks"]) == 40
    assert max(tone_payload["peaks"]) > 0.1
    assert tone_payload["duration_ms"] == 1900

    silence = client.get(
        f"/api/sessions/{session['id']}/audio/peaks",
        params={"buckets": 40, "start_ms": 1100, "end_ms": 1800},
    )
    assert silence.status_code == 200
    assert max(silence.json()["peaks"]) == 0.0

    assert (
        client.get(
            f"/api/sessions/{session['id']}/audio/peaks",
            params={"start_ms": 900, "end_ms": 900},
        ).status_code
        == 400
    )


def test_waveform_peaks_short_and_missing_recordings(client: TestClient) -> None:
    session = client.post("/api/sessions", json={"title": "short"}).json()
    assert (
        client.get(f"/api/sessions/{session['id']}/audio/peaks").status_code == 404
    )

    path = recording_path(client.app.state.settings.data_dir, session["id"])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(pcm_tone(20))
    payload = client.get(f"/api/sessions/{session['id']}/audio/peaks?buckets=32").json()
    assert payload["buckets"] == 32
    assert len(payload["peaks"]) == 32
    assert max(payload["peaks"]) > 0.0

    assert (
        client.get(f"/api/sessions/{session['id']}/audio/peaks?buckets=1").status_code
        == 422
    )
    assert (
        client.get(f"/api/sessions/{session['id']}/audio/peaks?buckets=99999").status_code
        == 422
    )


def test_audio_recording_can_be_disabled(client: TestClient) -> None:
    client.app.state.settings = replace(client.app.state.settings, record_audio=False)
    client.app.state.hub.settings = client.app.state.settings
    session = client.post("/api/sessions", json={"title": "no recording"}).json()
    stream_one_utterance(client, session["id"])

    data_dir: Path = client.app.state.settings.data_dir
    assert not recording_path(data_dir, session["id"]).exists()
    info = client.get(f"/api/sessions/{session['id']}/audio/info").json()
    assert info["available"] is False
    assert client.get(f"/api/sessions/{session['id']}/audio").status_code == 404
    assert (
        client.get(
            f"/api/sessions/{session['id']}/audio/clip",
            params={"start_ms": 0, "end_ms": 100},
        ).status_code
        == 404
    )


def test_benchmark_replays_recording_and_persists_results(client: TestClient) -> None:
    session = client.post("/api/sessions", json={"title": "benchmark"}).json()
    stream_one_utterance(client, session["id"])

    response = client.post(
        f"/api/sessions/{session['id']}/benchmark",
        json={
            "models": ["base", "small"],
            "reference": "Remember to create a follow up task for the latency budget.",
        },
    )
    assert response.status_code == 200
    events = [json.loads(line) for line in response.text.splitlines() if line]
    start = events[0]
    assert start["type"] == "start"
    assert start["segments"] >= 1
    assert start["reference"] is True

    completed = [event for event in events if event["type"] == "done"]
    assert len(completed) == 1
    benchmark = completed[0]["benchmark"]
    assert benchmark["id"].startswith("b_")
    assert benchmark["segments"] >= 1
    assert benchmark["recording_ms"] > 0
    assert len(benchmark["results"]) == 2
    for result in benchmark["results"]:
        assert result["engine"] == "mock"
        assert result["model"] == "mock-asr-1"
        assert result["segments"] >= 1
        assert result["transcript"]
        assert result["avg_ms"] >= 0
        assert result["wer"] == 0.0
        assert result["segments_detail"][0]["text"]

    listed = client.get(f"/api/sessions/{session['id']}/benchmarks").json()
    assert len(listed) == 1
    assert listed[0]["id"] == benchmark["id"]
    assert listed[0]["models"] == ["base", "small"]
    assert listed[0]["results"][0]["requested_model"] == "base"


def test_benchmark_requires_a_recording(client: TestClient) -> None:
    session = client.post("/api/sessions", json={"title": "empty"}).json()
    response = client.post(f"/api/sessions/{session['id']}/benchmark", json={"models": ["base"]})
    assert response.status_code == 400


def test_benchmark_language_can_override_the_session(client: TestClient) -> None:
    session = client.post(
        "/api/sessions",
        json={"title": "language", "settings": {"asr_language": "de"}},
    ).json()
    stream_one_utterance(client, session["id"])

    def run(body: dict) -> dict:
        response = client.post(f"/api/sessions/{session['id']}/benchmark", json=body)
        events = [json.loads(line) for line in response.text.splitlines() if line]
        return next(event["benchmark"] for event in events if event["type"] == "done")

    assert run({"models": ["base"]})["language"] == "de"
    assert run({"models": ["base"], "language": None})["language"] is None
    assert run({"models": ["base"], "language": "auto"})["language"] is None


def test_word_error_rate() -> None:
    assert word_error_rate("hello world", "hello world") == 0.0
    assert word_error_rate("hello world", "hello there") == 0.5
    assert word_error_rate("a b c", "a c") == 1 / 3
    assert word_error_rate("", "anything") is None


def test_audio_is_saved_before_asr_finishes(client: TestClient) -> None:
    """The recorder flush happens in the socket handler, not after the queue."""
    session = client.post("/api/sessions", json={"title": "ordered"}).json()
    data_dir: Path = client.app.state.settings.data_dir
    path = recording_path(data_dir, session["id"])

    with client.websocket_connect(f"/ws/{session['id']}") as websocket:
        websocket.receive_json()
        websocket.receive_json()
        websocket.send_bytes(pcm_tone(1000))
        # The server writes the frame before segmenting; wait for the first
        # audio.level event, which is produced in the same handler.
        for _ in range(20):
            message = websocket.receive_json()
            if message["type"] == "audio.level":
                break
        assert path.exists()
        assert path.stat().st_size == len(pcm_tone(1000))


def test_incremental_peaks_follow_a_growing_recording(tmp_path: Path) -> None:
    path = tmp_path / "growing.pcm"
    path.write_bytes(pcm_tone(90_000))

    first = incremental_peaks(path, 800)
    assert len(first) == 800
    assert max(first) > 0.1

    path.write_bytes(pcm_tone(90_000) + pcm_silence(10_000))
    second = incremental_peaks(path, 800)

    assert len(second) == 800
    assert second != first
    assert max(second[-80:]) == 0.0


def test_incremental_peaks_reset_when_the_file_shrinks(tmp_path: Path) -> None:
    path = tmp_path / "shrinking.pcm"
    path.write_bytes(pcm_tone(90_000))
    assert max(incremental_peaks(path, 800)) > 0.1

    path.write_bytes(pcm_silence(90_000))
    assert max(incremental_peaks(path, 800)) == 0.0


def test_recorder_stops_at_the_budget(tmp_path: Path) -> None:
    path = tmp_path / "recording.pcm"
    recorder = AudioRecorder(path, max_bytes=100)

    recorder.write(b"\x00" * 80)
    with pytest.raises(RecordingLimitError):
        recorder.write(b"\x00" * 40)
    recorder.close()

    assert path.stat().st_size == 100
    assert recorder.size_bytes == 100
    assert recorder.limit_ratio == 1.0


def test_recorder_rejects_writes_after_the_budget(tmp_path: Path) -> None:
    path = tmp_path / "recording.pcm"
    recorder = AudioRecorder(path, max_bytes=64)
    recorder.write(b"\x00" * 64)

    with pytest.raises(RecordingLimitError):
        recorder.write(b"\x00" * 2)
    recorder.close()

    assert path.stat().st_size == 64


def test_recording_info_reports_the_budget(tmp_path: Path) -> None:
    path = recording_path(tmp_path, "s_budget")
    path.parent.mkdir(parents=True)
    path.write_bytes(b"\x00" * 100)

    info = recording_info(tmp_path, "s_budget", limit_bytes=200)

    assert info["size_bytes"] == 100
    assert info["limit_bytes"] == 200
    assert info["remaining_bytes"] == 100
    assert info["limit_ratio"] == 0.5
    assert info["limit_reached"] is False

    reached = recording_info(tmp_path, "s_budget", limit_bytes=100)
    assert reached["limit_reached"] is True
    assert reached["remaining_bytes"] == 0


def test_retention_removes_old_and_excess_recordings(tmp_path: Path) -> None:
    directory = recording_dir(tmp_path)
    directory.mkdir(parents=True)
    now = time.time()
    for name, age, size in (
        ("old.pcm", 3 * 86_400, 100),
        ("middle.pcm", 2 * 86_400, 100),
        ("fresh.pcm", 0, 100),
        ("active.pcm", 4 * 86_400, 100),
    ):
        path = directory / name
        path.write_bytes(b"\x00" * size)
        stamp = now - age
        os.utime(path, (stamp, stamp))

    removed = enforce_recording_retention(
        tmp_path,
        max_age_days=1,
        max_total_bytes=150,
        active_session_ids={"active"},
        now=now,
    )

    names = {path.name for path in removed}
    assert "old.pcm" in names
    assert "middle.pcm" in names
    assert "active.pcm" not in names
    assert (directory / "active.pcm").exists()
    assert sum(path.stat().st_size for path in directory.iterdir()) <= 150


def test_runtime_stops_recording_at_the_budget(client: TestClient) -> None:
    settings = client.app.state.settings
    capped = replace(settings, recording_max_gb=10_000 / 1024**3)
    client.app.state.settings = capped
    client.app.state.hub.settings = capped

    session = client.post("/api/sessions", json={"title": "budget"}).json()
    with client.websocket_connect(f"/ws/{session['id']}") as websocket:
        websocket.receive_json()  # snapshot
        websocket.receive_json()  # state
        websocket.send_bytes(pcm_tone(1000))

        warning = None
        for _ in range(80):
            message = websocket.receive_json()
            if message["type"] == "warning" and "recording stopped" in message["message"].lower():
                warning = message
                break

    assert warning is not None
    path = recording_path(client.app.state.settings.data_dir, session["id"])
    assert 0 < path.stat().st_size <= 10_000
