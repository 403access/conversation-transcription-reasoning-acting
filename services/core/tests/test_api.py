from __future__ import annotations

from fastapi.testclient import TestClient


def test_health(client: TestClient) -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["engines"]["asr"]["engine"] == "mock"
    assert body["engines"]["llm"]["engine"] == "mock"


def test_models(client: TestClient) -> None:
    body = client.get("/api/models").json()
    assert "tiny.en" in body["asr_models"]
    assert "gemma3:4b" in body["llm_suggestions"]
    assert "gemma3:12b" in body["llm_suggestions"]
    assert body["llm"]["mock"] is True


def test_session_lifecycle(client: TestClient) -> None:
    created = client.post("/api/sessions", json={"title": "Standup"}).json()
    session_id = created["id"]
    assert created["title"] == "Standup"

    listed = client.get("/api/sessions").json()
    assert [item["id"] for item in listed] == [session_id]
    assert listed[0]["utterance_count"] == 0

    patched = client.patch(
        f"/api/sessions/{session_id}", json={"title": "Standup · renamed"}
    ).json()
    assert patched["title"] == "Standup · renamed"

    snapshot = client.get(f"/api/sessions/{session_id}").json()
    assert snapshot["session"]["id"] == session_id
    assert snapshot["utterances"] == []

    export = client.get(f"/api/sessions/{session_id}/export")
    assert export.status_code == 200
    assert "# Standup · renamed" in export.text
    assert "No utterances" in export.text

    assert client.delete(f"/api/sessions/{session_id}").status_code == 204
    assert client.get(f"/api/sessions/{session_id}").status_code == 404


def test_reasoning_requires_transcript(client: TestClient) -> None:
    created = client.post("/api/sessions", json={}).json()
    response = client.post(f"/api/sessions/{created['id']}/reason", json={})
    assert response.status_code == 200
    snapshot = client.get(f"/api/sessions/{created['id']}").json()
    assert snapshot["reasoning"] == []


def test_unknown_session(client: TestClient) -> None:
    assert client.get("/api/sessions/nope").status_code == 404
    assert client.delete("/api/sessions/nope").status_code == 404


def test_utterance_speaker_round_trip(client: TestClient) -> None:
    created = client.post("/api/sessions", json={"title": "Diarization"}).json()
    client.app.state.store.add_utterance(
        created["id"],
        "hello from a labelled speaker",
        0,
        1000,
        "en",
        latency_ms=8,
        speaker="speaker-a",
    )

    snapshot = client.get(f"/api/sessions/{created['id']}").json()
    assert snapshot["utterances"][0]["speaker"] == "speaker-a"

    export = client.get(f"/api/sessions/{created['id']}/export").text
    assert "**speaker-a**" in export


def test_profiles_endpoint(client: TestClient) -> None:
    body = client.get("/api/profiles").json()
    assert body["default"] == "balanced"
    balanced = next(item for item in body["profiles"] if item["id"] == "balanced")
    assert balanced["pipeline"] == "realtime"
    assert balanced["available"] is False  # conftest runs with mock engines
    assert any("faster-whisper" in item for item in balanced["missing"])


def test_create_session_from_profile(client: TestClient) -> None:
    created = client.post("/api/sessions", json={"profile": "balanced"}).json()
    settings = created["settings"]
    assert settings["profile"] == "balanced"
    assert settings["asr_model"] == "base"
    assert settings["reasoning_enabled"] is True
    assert settings["reason_every"] == 1


def test_profile_accepts_explicit_overrides(client: TestClient) -> None:
    created = client.post(
        "/api/sessions",
        json={
            "profile": "balanced",
            "settings": {"asr_language": "de", "reason_every": 3},
        },
    ).json()
    settings = created["settings"]
    assert settings["profile"] == "balanced"
    assert settings["asr_language"] == "de"
    assert settings["reason_every"] == 3


def test_unknown_profile_is_rejected(client: TestClient) -> None:
    response = client.post("/api/sessions", json={"profile": "does-not-exist"})
    assert response.status_code == 400
