from __future__ import annotations

import base64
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
        assert reasoning["latency_ms"] >= 0
        assert reasoning["prompt_tokens"] > 0
        assert reasoning["completion_tokens"] > 0
        assert reasoning["total_tokens"] == (
            reasoning["prompt_tokens"] + reasoning["completion_tokens"]
        )
        assert "```" not in reasoning["text"]
        assert {item["action"]["type"] for item in actions} == {"note.add", "task.create"}
        assert all(item["action"]["status"] == "executed" for item in actions)
        assert all(item["action"]["latency_ms"] is not None for item in actions)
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


def test_auto_speech_speaks_reasoning_as_local_wav(client: TestClient) -> None:
    session = client.post(
        "/api/sessions",
        json={"title": "voice", "settings": {"auto_reason": False, "speak_replies": True}},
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

        websocket.send_json({"type": "control.reason"})

        reasoning = None
        speech = None
        started = None
        for _ in range(300):
            message = websocket.receive_json()
            if message["type"] == "reasoning.final":
                reasoning = message["reasoning"]
            elif message["type"] == "speech.start":
                started = message
            elif message["type"] == "speech.final":
                speech = message
            if reasoning is not None and speech is not None:
                break

        assert reasoning is not None
        assert started is not None
        assert started["source"] == "auto"
        assert started["engine"] == "mock"
        assert speech is not None
        assert speech["source"] == "auto"
        assert speech["text"] == reasoning["text"]
        assert speech["language"] == "en"
        assert speech["latency_ms"] >= 0
        assert speech["duration_ms"] > 0
        assert speech["chars"] == len(reasoning["text"])
        assert speech["words"] > 0
        assert speech["realtime_factor"] is not None
        assert base64.b64decode(speech["audio"]).startswith(b"RIFF")


def test_manual_speak_and_stop_round_trip(client: TestClient) -> None:
    session = client.post("/api/sessions", json={"title": "voice"}).json()

    with client.websocket_connect(f"/ws/{session['id']}") as websocket:
        websocket.receive_json()  # snapshot
        websocket.receive_json()  # state

        websocket.send_json(
            {"type": "control.speak", "text": "Hello from the local voice", "voice": "mock"}
        )

        speech = None
        for _ in range(80):
            message = websocket.receive_json()
            if message["type"] == "speech.final":
                speech = message
                break
        assert speech is not None
        assert speech["text"] == "Hello from the local voice"
        assert speech["voice"] == "mock"
        assert speech["source"] == "manual"

        websocket.send_json({"type": "control.stop_speech"})
        for _ in range(20):
            message = websocket.receive_json()
            if message["type"] == "speech.stopped":
                assert message["reason"] == "operator"
                break
        else:
            raise AssertionError("stop_speech was not acknowledged")


def test_manual_speak_streams_long_replies_in_chunks(client: TestClient) -> None:
    session = client.post("/api/sessions", json={"title": "voice chunks"}).json()
    text = (
        "The first sentence is deliberately long enough to stand on its own and "
        "exercise the sentence splitter. The second sentence follows immediately "
        "and should be synthesized only after the first chunk has been sent to the "
        "dashboard. The third sentence closes the reply and verifies that the "
        "aggregate duration and character count still describe the whole text."
    )

    with client.websocket_connect(f"/ws/{session['id']}") as websocket:
        websocket.receive_json()  # snapshot
        websocket.receive_json()  # state

        websocket.send_json({"type": "control.speak", "text": text, "voice": "mock"})

        started = None
        chunks = []
        final = None
        for _ in range(200):
            message = websocket.receive_json()
            if message["type"] == "speech.start":
                started = message
            elif message["type"] == "speech.chunk":
                chunks.append(message)
            elif message["type"] == "speech.final":
                final = message
                break

        assert started is not None
        assert started["chunk_count"] >= 2
        assert len(chunks) + 1 == started["chunk_count"]
        assert [chunk["index"] for chunk in chunks] == list(range(len(chunks)))
        assert all(
            base64.b64decode(chunk["audio"]).startswith(b"RIFF") for chunk in chunks
        )
        assert final is not None
        assert final["text"] == text
        assert final["chunk_count"] == started["chunk_count"]
        assert final["chars"] == len(text)
        assert final["duration_ms"] >= sum(chunk["duration_ms"] for chunk in chunks)
        assert final["latency_ms"] >= sum(chunk["latency_ms"] for chunk in chunks)
        assert base64.b64decode(final["audio"]).startswith(b"RIFF")


def test_manual_speak_without_text_or_reasoning_warns(client: TestClient) -> None:
    session = client.post("/api/sessions", json={}).json()

    with client.websocket_connect(f"/ws/{session['id']}") as websocket:
        websocket.receive_json()  # snapshot
        websocket.receive_json()  # state
        websocket.send_json({"type": "control.speak"})

        for _ in range(20):
            message = websocket.receive_json()
            if message["type"] == "warning":
                assert "Nothing to speak" in message["message"]
                break
        else:
            raise AssertionError("expected a warning")


def test_speech_is_fanned_out_to_every_client(client: TestClient) -> None:
    session = client.post("/api/sessions", json={}).json()

    with client.websocket_connect(f"/ws/{session['id']}") as first:
        first.receive_json()
        first.receive_json()
        with client.websocket_connect(f"/ws/{session['id']}") as second:
            second.receive_json()
            second.receive_json()

            first.send_json({"type": "control.speak", "text": "Shared local voice"})

            for socket in (first, second):
                speech = None
                for _ in range(80):
                    message = socket.receive_json()
                    if message["type"] == "speech.final":
                        speech = message
                        break
                assert speech is not None
                assert speech["text"] == "Shared local voice"


def test_settings_update_via_socket(client: TestClient) -> None:
    session = client.post("/api/sessions", json={}).json()
    with client.websocket_connect(f"/ws/{session['id']}") as websocket:
        websocket.receive_json()
        websocket.receive_json()
        websocket.send_json(
            {
                "type": "control.update_settings",
                "settings": {
                    "context_utterances": 4,
                    "auto_reason": False,
                    "audio_chunk_ms": 60,
                },
            }
        )
        for _ in range(10):
            message = websocket.receive_json()
            if message["type"] == "session.settings":
                assert message["settings"]["context_utterances"] == 4
                assert message["settings"]["auto_reason"] is False
                assert message["settings"]["audio_chunk_ms"] == 60
                break
        else:
            raise AssertionError("settings were not acknowledged")

    stored = client.get(f"/api/sessions/{session['id']}").json()["session"]
    assert stored["settings"]["context_utterances"] == 4
    assert stored["settings"]["audio_chunk_ms"] == 60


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
