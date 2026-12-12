from __future__ import annotations

import time

from fastapi.testclient import TestClient

from tests.audio import pcm_silence, pcm_tone


def push_utterance(websocket) -> dict:
    websocket.send_bytes(pcm_tone(800))
    websocket.send_bytes(pcm_silence(750))
    for _ in range(80):
        message = websocket.receive_json()
        if message["type"] == "utterance.final":
            return message["utterance"]
    raise AssertionError("no utterance.final received")


def test_stream_produces_transcript_reasoning_and_actions(client: TestClient) -> None:
    session = client.post(
        "/api/sessions", json={"title": "ws", "settings": {"auto_reason": False}}
    ).json()

    with client.websocket_connect(f"/ws/{session['id']}") as websocket:
        snapshot = websocket.receive_json()
        assert snapshot["type"] == "session.snapshot"
        state = websocket.receive_json()
        assert state["type"] == "session.state"

        websocket.send_bytes(pcm_tone(1000))
        websocket.send_bytes(pcm_silence(900))

        utterance = None
        for _ in range(40):
            message = websocket.receive_json()
            if message["type"] == "utterance.final":
                utterance = message["utterance"]
                break
        assert utterance is not None
        assert "task" in utterance["text"].lower()

        websocket.send_json({"type": "control.reason"})

        reasoning = None
        stream_ids: set[str] = set()
        actions = []
        for _ in range(200):
            message = websocket.receive_json()
            if message["type"] == "reasoning.start":
                stream_ids.add(message["id"])
            elif message["type"] == "reasoning.final":
                reasoning = message["reasoning"]
                stream_ids.add(reasoning["id"])
            elif message["type"] == "action.executed":
                actions.append(message)
            if reasoning is not None and len(actions) >= 2:
                break

        assert reasoning is not None
        assert len(stream_ids) == 1, "streaming and stored reasoning ids must match"
        assert reasoning["engine"] == "mock"
        assert "```" not in reasoning["text"]
        assert {item["action"]["type"] for item in actions} == {"note.add", "task.create"}
        assert all(item["action"]["status"] == "executed" for item in actions)
        assert all(item["artifact"] for item in actions)

    persisted = client.get(f"/api/sessions/{session['id']}").json()
    assert len(persisted["utterances"]) == 1
    assert len(persisted["reasoning"]) == 1
    assert len(persisted["artifacts"]) == 2


def test_german_session_answers_in_german(client: TestClient) -> None:
    session = client.post(
        "/api/sessions",
        json={
            "title": "deutsch",
            "settings": {"auto_reason": False, "asr_language": "de"},
        },
    ).json()

    with client.websocket_connect(f"/ws/{session['id']}") as websocket:
        websocket.receive_json()  # snapshot
        websocket.receive_json()  # state

        websocket.send_bytes(pcm_tone(1000))
        websocket.send_bytes(pcm_silence(900))

        utterance = None
        for _ in range(40):
            message = websocket.receive_json()
            if message["type"] == "utterance.final":
                utterance = message["utterance"]
                break
        assert utterance is not None
        assert utterance["language"] == "de"
        assert "Erinnere mich" in utterance["text"]

        websocket.send_json({"type": "control.reason"})

        reasoning = None
        actions = []
        for _ in range(200):
            message = websocket.receive_json()
            if message["type"] == "reasoning.final":
                reasoning = message["reasoning"]
            elif message["type"] == "action.executed":
                actions.append(message)
            if reasoning is not None and len(actions) >= 2:
                break

        assert reasoning is not None
        assert "Unterhaltung bleibt lokal" in reasoning["text"]
        assert "Kernpunkt" in reasoning["text"] or any(
            "Kernpunkt" in str(item["action"]["payload"]) for item in actions
        )
        payloads = [item["action"]["payload"] for item in actions]
        assert any("Kernpunkt" in str(payload) for payload in payloads)
        assert any("Folgeaufgabe" in str(payload) for payload in payloads)


def test_settings_update_via_socket(client: TestClient) -> None:
    session = client.post("/api/sessions", json={}).json()
    with client.websocket_connect(f"/ws/{session['id']}") as websocket:
        websocket.receive_json()
        websocket.receive_json()
        websocket.send_json(
            {
                "type": "control.update_settings",
                "settings": {"context_utterances": 4, "auto_reason": False},
            }
        )
        for _ in range(10):
            message = websocket.receive_json()
            if message["type"] == "session.settings":
                assert message["settings"]["context_utterances"] == 4
                assert message["settings"]["auto_reason"] is False
                break
        else:
            raise AssertionError("settings were not acknowledged")

    stored = client.get(f"/api/sessions/{session['id']}").json()["session"]
    assert stored["settings"]["context_utterances"] == 4


def test_capture_only_profile_disables_reasoning(client: TestClient) -> None:
    session = client.post("/api/sessions", json={"profile": "capture-only"}).json()

    with client.websocket_connect(f"/ws/{session['id']}") as websocket:
        websocket.receive_json()  # snapshot
        state = websocket.receive_json()
        assert state["engines"]["llm"]["engine"] == "off"

        utterance = push_utterance(websocket)
        assert utterance["text"]

        websocket.send_json({"type": "control.reason"})
        warning = None
        for _ in range(40):
            message = websocket.receive_json()
            if message["type"] == "warning":
                warning = message
                break
        assert warning is not None
        assert "disabled" in warning["message"]

    snapshot = client.get(f"/api/sessions/{session['id']}").json()
    assert snapshot["session"]["settings"]["profile"] == "capture-only"
    assert len(snapshot["utterances"]) == 1
    assert snapshot["reasoning"] == []


def test_digest_profile_reasons_every_n_utterances(client: TestClient) -> None:
    session = client.post(
        "/api/sessions",
        json={
            "profile": "digest",
            "settings": {"reason_every": 2, "reason_debounce_ms": 250},
        },
    ).json()

    with client.websocket_connect(f"/ws/{session['id']}") as websocket:
        websocket.receive_json()  # snapshot
        websocket.receive_json()  # state

        push_utterance(websocket)
        time.sleep(0.6)
        assert client.app.state.store.list_reasoning(session["id"]) == []

        push_utterance(websocket)
        reasoning = None
        for _ in range(200):
            message = websocket.receive_json()
            if message["type"] == "reasoning.final":
                reasoning = message["reasoning"]
                break
        assert reasoning is not None
        assert reasoning["engine"] == "mock"

    snapshot = client.get(f"/api/sessions/{session['id']}").json()
    assert len(snapshot["utterances"]) == 2
    assert len(snapshot["reasoning"]) == 1
