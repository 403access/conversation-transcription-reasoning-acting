from __future__ import annotations

import json

from fastapi.testclient import TestClient

from ctra.asr_eval import results_path, save_status, status_path
from ctra.config import Settings


def stored_result() -> dict:
    return {
        "generated_at": "2026-12-13T01:00:00+00:00",
        "host": {"platform": "test", "machine": "arm64"},
        "fixtures": [
            {
                "id": "clean-interrogation",
                "profile": "clean",
                "language": "en",
                "duration_s": 44.7,
                "source": {"title": "Kansas City Confidential (1952)"},
                "notes": "",
            }
        ],
        "models": ["base"],
        "rows": [],
        "summary": [
            {
                "model": "base",
                "engine": "faster-whisper",
                "fixtures": 1,
                "wer": 0.145,
                "p95_ms": 1200.0,
                "mean_realtime_factor": 9.0,
                "failures": 0,
            }
        ],
    }


def test_eval_fixtures_have_profiles_and_sources(client: TestClient) -> None:
    payload = client.get("/api/eval/asr/fixtures").json()

    assert len(payload) >= 40
    assert {fixture["profile"] for fixture in payload} == {"clean", "accented", "noisy"}
    for fixture in payload:
        assert fixture["source"]["title"]
        assert fixture["source"]["platform"]
        assert fixture["duration_s"] >= 6
        # Bulk audio is fetched on demand and may be absent until then.
        assert isinstance(fixture["has_audio"], bool)
        content = fixture["content"]
        assert content["kind"]
        assert content["year"] >= 1900
        assert content["speakers"] >= 1
        assert content["accent"]
        assert fixture["reference"]
        assert fixture["reference_words"] > 0


def test_eval_fixture_audio_is_served_as_wav(client: TestClient) -> None:
    response = client.get("/api/eval/asr/fixtures/clean-interrogation/audio")

    assert response.status_code == 200
    assert response.headers["content-type"] == "audio/wav"
    assert response.content[:4] == b"RIFF"
    assert len(response.content) > 44


def test_eval_fixture_audio_404_for_unknown_id(client: TestClient) -> None:
    assert client.get("/api/eval/asr/fixtures/nope/audio").status_code == 404


def test_eval_result_missing_until_saved(client: TestClient, settings: Settings) -> None:
    assert client.get("/api/eval/asr").status_code == 404

    path = results_path(settings.data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(stored_result()), encoding="utf-8")

    payload = client.get("/api/eval/asr").json()
    assert payload["summary"][0]["model"] == "base"
    assert payload["fixtures"][0]["id"] == "clean-interrogation"


def test_eval_status_serves_progress_and_partial_rows(
    client: TestClient, settings: Settings
) -> None:
    payload = {
        "running": True,
        "models": ["small", "large-v3-turbo"],
        "completed": ["small"],
        "current": "large-v3-turbo",
        "queued": [],
        "progress": {
            "large-v3-turbo": {
                "done": 1,
                "total": 500,
                "duration_s": 44.7,
                "total_duration_s": 9360.0,
            }
        },
        "rows": [{"fixture": "clean-interrogation", "model": "large-v3-turbo", "wer": 0.091}],
        "updated_at": "2026-12-14T19:00:00+00:00",
    }
    path = status_path(settings.data_dir)
    save_status(path, payload)

    response = client.get("/api/eval/asr/status")

    assert response.status_code == 200
    assert response.json() == payload
    assert not path.with_name(f".{path.name}.tmp").exists()


def test_eval_rejects_unknown_model(client: TestClient) -> None:
    response = client.post("/api/eval/asr", json={"models": ["not-a-model"]})

    assert response.status_code == 400
    assert "unknown ASR model" in response.json()["detail"]


def test_eval_rejects_out_of_range_threshold(client: TestClient) -> None:
    response = client.post("/api/eval/asr", json={"models": ["base"], "vad_threshold": 4})

    assert response.status_code == 422


def test_eval_requires_a_model(client: TestClient) -> None:
    assert client.post("/api/eval/asr", json={"models": []}).status_code == 422


def test_eval_accepts_every_installed_model_count(client: TestClient) -> None:
    models = [
        "tiny",
        "base",
        "small",
        "medium",
        "large-v3",
        "large-v3-turbo",
        "tiny.en",
        "base.en",
        "parakeet-tdt-0.6b-v3",
        "apple-speech",
    ]
    response = client.post("/api/eval/asr", json={"models": models})
    # Mock engines reject missing models with a readable 400, not a 422
    # validation error from the old eight-model cap.
    assert response.status_code == 400
    assert "not installed" in response.json()["detail"]


def test_eval_fixture_thumbnail_is_served_as_jpeg(client: TestClient) -> None:
    response = client.get("/api/eval/asr/fixtures/clean-interrogation/thumbnail")

    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"
    assert response.content[:2] == b"\xff\xd8"
    assert response.headers["cache-control"].startswith("public")


def test_eval_fixtures_advertise_thumbnails(client: TestClient) -> None:
    payload = client.get("/api/eval/asr/fixtures").json()

    assert payload
    for fixture in payload:
        source = fixture.get("source") or {}
        if source.get("platform") == "youtube":
            assert fixture["has_thumbnail"]
        else:
            assert not fixture["has_thumbnail"]


def ensemble_result() -> dict:
    fixtures = [
        {
            "id": "clip-a",
            "profile": "clean",
            "language": "en",
            "duration_s": 12.0,
            "source": {"title": "Clip A"},
            "notes": "",
            "reference": "hello world",
        },
        {
            "id": "clip-b",
            "profile": "noisy",
            "language": "de",
            "duration_s": 18.0,
            "source": {"title": "Clip B"},
            "notes": "",
            "reference": "guten morgen",
        },
    ]
    rows = [
        {
            "fixture": "clip-a",
            "profile": "clean",
            "model": "large-v3",
            "engine": "faster-whisper",
            "language": "en",
            "wer": 0.0,
            "reference_words": 2,
            "transcript": "hello world",
            "reference": "hello world",
            "error": None,
            "p95_ms": 120.0,
        },
        {
            "fixture": "clip-a",
            "profile": "clean",
            "model": "small",
            "engine": "faster-whisper",
            "language": "en",
            "wer": 0.5,
            "reference_words": 2,
            "transcript": "hello word",
            "reference": "hello world",
            "error": None,
            "p95_ms": 40.0,
        },
        {
            "fixture": "clip-b",
            "profile": "noisy",
            "model": "large-v3",
            "engine": "faster-whisper",
            "language": "de",
            "wer": 1.0,
            "reference_words": 2,
            "transcript": "guten morgen",
            "reference": "guten morgen",
            "error": None,
            "p95_ms": 130.0,
        },
        {
            "fixture": "clip-b",
            "profile": "noisy",
            "model": "small",
            "engine": "faster-whisper",
            "language": "de",
            "wer": 0.0,
            "reference_words": 2,
            "transcript": "guten morgen",
            "reference": "guten morgen",
            "error": None,
            "p95_ms": 45.0,
        },
    ]
    return {
        "generated_at": "2026-12-15T12:00:00+00:00",
        "host": {"platform": "test", "machine": "arm64"},
        "fixtures": fixtures,
        "models": ["large-v3", "small"],
        "rows": rows,
        "summary": [],
    }


def test_eval_ensemble_simulates_without_audio(client: TestClient, settings: Settings) -> None:
    assert client.get("/api/eval/asr/ensemble").status_code == 404
    path = results_path(settings.data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(ensemble_result()), encoding="utf-8")

    report = client.get("/api/eval/asr/ensemble").json()
    assert report["available_models"] == ["large-v3", "small"]
    assert report["selection"]["models"] == ["large-v3", "small"]
    assert report["selection"]["metrics"]["oracle"] == 0.0

    response = client.post(
        "/api/eval/asr/ensemble",
        json={"models": ["large-v3", "small"], "primary": "large-v3"},
    )
    assert response.status_code == 200
    selection = response.json()["selection"]
    assert selection["primary"] == "large-v3"
    assert selection["metrics"]["best_single_model"] == "small"
    assert selection["metrics"]["rover"] == 0.0
    assert len(selection["rows"]) == 2
    assert len(selection["rows"][0]["candidates"]) == 2
    assert selection["breakdown"]["profile"][0]["clips"] == 1

    rejected = client.post("/api/eval/asr/ensemble", json={"models": ["not-in-result"]})
    assert rejected.status_code == 400
