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
