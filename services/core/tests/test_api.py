from __future__ import annotations

import base64
import json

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
    assert "apple-speech" in body["asr_eval_models"]
    assert "apple-speech" not in body["asr_models"]
    assert "cohere-transcribe-14-lang" in body["asr_eval_models"]
    assert "cohere-transcribe-14-lang" not in body["asr_models"]
    assert set(body["asr_installed"]).issubset(set(body["asr_eval_models"]))
    assert "gemma3:4b" in body["llm_suggestions"]
    assert "gemma3:12b" in body["llm_suggestions"]
    assert "gemma4:e4b-it-qat" in body["llm_suggestions"]
    assert "qwen3.5:4b" in body["llm_suggestions"]
    assert "granite4.2:3b" in body["llm_suggestions"]
    assert "ministral-3:3b" in body["llm_suggestions"]
    assert body["llm"]["mock"] is True


def test_models_exposes_rich_catalogs_and_supporting_models(client: TestClient) -> None:
    body = client.get("/api/models").json()
    asr_catalog = {entry["id"]: entry for entry in body["asr_catalog"]}
    assert asr_catalog["base"]["license"] == "MIT"
    assert asr_catalog["base"]["multilingual"] is True
    assert asr_catalog["apple-speech"]["engine"] == "apple-speech"
    assert asr_catalog["parakeet-tdt-0.6b-v3"]["license"] == "CC-BY-4.0"

    llm_catalog = {entry["id"]: entry for entry in body["llm_catalog"]}
    assert llm_catalog["qwen3.5:4b"]["recommended"] is True
    assert llm_catalog["qwen3.5:4b"]["license"] == "Apache 2.0"
    assert llm_catalog["qwen3.5:4b"]["german"] is True
    assert llm_catalog["granite4.2:3b"]["context_k"] == 128
    assert llm_catalog["gemma4:e4b"]["capabilities"] == [
        "vision",
        "audio",
        "tools",
        "thinking",
    ]
    assert llm_catalog["llama3.2:3b"]["legacy"] is True

    categories = {entry["category"] for entry in body["supporting_models"]}
    assert {"embedding", "reranker", "vad", "diarization", "tts", "stt"} <= categories
    embedding = next(
        entry for entry in body["supporting_models"] if entry["id"] == "qwen3-embedding:0.6b"
    )
    assert embedding["recommended"] is True
    assert embedding["tag"] == "qwen3-embedding:0.6b"
    assert embedding["installable"] is True
    assert body["llm_eval_models"] == ["mock-reasoner-1"]


def test_pull_model_streams_progress_and_refreshes_models(client: TestClient, monkeypatch) -> None:
    async def fake_pull(base_url: str, model: str):
        assert base_url
        assert model == "gemma3:4b"
        yield {"status": "pulling manifest"}
        yield {"status": "downloading", "total": 100, "completed": 40}

    async def fake_list(base_url: str) -> list[str]:
        assert base_url
        return ["gemma3:4b", "llama3.2:3b"]

    monkeypatch.setattr("ctra.api.pull_model", fake_pull)
    monkeypatch.setattr("ctra.api.list_models", fake_list)

    response = client.post("/api/models/pull", json={"model": "gemma3:4b"})
    assert response.status_code == 200
    events = [json.loads(line) for line in response.text.splitlines() if line]
    assert events[0] == {
        "type": "progress",
        "model": "gemma3:4b",
        "status": "pulling manifest",
    }
    assert events[1]["completed"] == 40
    assert events[-1] == {
        "type": "done",
        "model": "gemma3:4b",
        "models": ["gemma3:4b", "llama3.2:3b"],
    }
    assert client.app.state.engines.ollama_models == ["gemma3:4b", "llama3.2:3b"]


def test_pull_model_reports_ollama_errors(client: TestClient, monkeypatch) -> None:
    async def fake_pull(base_url: str, model: str):
        raise RuntimeError("pull model manifest: file does not exist")
        yield {}  # pragma: no cover - makes this an async generator

    monkeypatch.setattr("ctra.api.pull_model", fake_pull)

    response = client.post("/api/models/pull", json={"model": "missing:1b"})
    assert response.status_code == 200
    events = [json.loads(line) for line in response.text.splitlines() if line]
    assert events == [
        {
            "type": "error",
            "detail": "pull model manifest: file does not exist",
        }
    ]


def test_pull_model_rejects_invalid_tags(client: TestClient) -> None:
    assert client.post("/api/models/pull", json={"model": "bad model"}).status_code == 422


def test_model_capabilities_reports_vision(client: TestClient, monkeypatch) -> None:
    async def fake_show(base_url: str, model: str) -> dict:
        assert model == "llava:7b"
        return {
            "capabilities": ["completion", "vision"],
            "details": {"families": ["llama", "clip"]},
        }

    monkeypatch.setattr("ctra.api.show_model", fake_show)
    body = client.get("/api/models/capabilities", params={"model": "llava:7b"}).json()
    assert body["available"] is True
    assert body["vision"] is True
    assert body["audio"] is False
    assert body["capabilities"] == ["completion", "vision"]


def test_chat_preview_streams_with_mock_engine(client: TestClient) -> None:
    response = client.post(
        "/api/models/chat",
        json={"model": "llama3.2:3b", "messages": [{"role": "user", "content": "Hello"}]},
    )
    assert response.status_code == 200
    events = [json.loads(line) for line in response.text.splitlines() if line]
    assert events[0]["type"] == "start"
    assert events[0]["engine"] == "mock"
    assert "".join(event["text"] for event in events if event["type"] == "delta")
    assert events[-1]["type"] == "done"
    assert events[-1]["elapsed_ms"] >= 0
    assert events[-1]["first_token_ms"] is not None
    usage = events[-1]["usage"]
    assert usage["prompt_tokens"] > 0
    assert usage["completion_tokens"] > 0
    assert usage["total_tokens"] == usage["prompt_tokens"] + usage["completion_tokens"]


def test_transcribe_preview_uses_mock_pcm(client: TestClient) -> None:
    body = b"\x00\x00" * 16_000
    response = client.post(
        "/api/models/transcribe",
        params={"model": "base"},
        content=body,
        headers={"Content-Type": "application/octet-stream"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["engine"] == "mock"
    assert payload["text"]
    assert payload["audio_ms"] == 1000
    assert payload["latency_ms"] >= 0
    assert payload["realtime_factor"] is not None
    assert payload["words"] >= 1
    assert payload["chars"] >= payload["words"]


def test_transcribe_preview_rejects_invalid_pcm(client: TestClient) -> None:
    response = client.post(
        "/api/models/transcribe",
        params={"model": "base"},
        content=b"\x00",
        headers={"Content-Type": "application/octet-stream"},
    )
    assert response.status_code == 400


def test_speak_preview_returns_wav(client: TestClient) -> None:
    response = client.post(
        "/api/models/speak",
        json={"text": "Hello from the local voice", "voice": "mock"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["engine"] == "mock"
    assert payload["mime"] == "audio/wav"
    assert payload["latency_ms"] >= 0
    assert payload["duration_ms"] > 0
    assert payload["chars"] == len("Hello from the local voice")
    assert payload["words"] == 5
    assert payload["realtime_factor"] is not None
    assert base64.b64decode(payload["audio"]).startswith(b"RIFF")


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
    assert settings["audio_chunk_ms"] == 100


def test_profile_accepts_explicit_overrides(client: TestClient) -> None:
    created = client.post(
        "/api/sessions",
        json={
            "profile": "balanced",
            "settings": {"asr_language": "de", "reason_every": 3, "audio_chunk_ms": 40},
        },
    ).json()
    settings = created["settings"]
    assert settings["profile"] == "balanced"
    assert settings["asr_language"] == "de"
    assert settings["reason_every"] == 3
    assert settings["audio_chunk_ms"] == 40


def test_unknown_profile_is_rejected(client: TestClient) -> None:
    response = client.post("/api/sessions", json={"profile": "does-not-exist"})
    assert response.status_code == 400


def test_system_endpoint_reports_hardware_and_catalog(client: TestClient) -> None:
    body = client.get("/api/system").json()
    assert body["system"]["cpu"]["count"] >= 1
    assert "memory" in body["system"]
    assert any(item["id"] == "base" for item in body["catalog"]["asr_models"])
    assert any(item["id"] == "llama3.2:3b" for item in body["catalog"]["llm_models"])
    assert body["defaults"]["num_ctx"] == 4096


def test_estimate_resources_compares_stack_with_machine(client: TestClient) -> None:
    response = client.post(
        "/api/resources/estimate",
        json={
            "asr_engine": "auto",
            "asr_model": "base",
            "llm_engine": "ollama",
            "llm_model": "llama3.2:3b",
            "reasoning_enabled": True,
            "num_ctx": 4096,
            "tts_engine": "say",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["estimate"]["ram"]["required"] > 0
    assert body["estimate"]["verdict"] in {"comfortable", "tight", "insufficient"}
    assert body["system"]["cpu"]["count"] >= 1


def test_custom_profile_lifecycle(client: TestClient) -> None:
    created = client.post(
        "/api/profiles",
        json={
            "id": "my-desk",
            "name": "My Desk",
            "pipeline": "realtime",
            "asr_model": "small",
            "llm_model": "gemma3:4b",
            "reason_every": 1,
            "context_utterances": 12,
            "reason_debounce_ms": 900,
        },
    )
    assert created.status_code == 201
    profile = created.json()
    assert profile["custom"] is True
    assert profile["stack"]["asr_model"] == "small"
    assert profile["resources"]["ram"]["required"] > 0

    listed = client.get("/api/profiles").json()
    ids = [item["id"] for item in listed["profiles"]]
    assert ids[-1] == "my-desk"
    assert len(ids) == 15

    session = client.post("/api/sessions", json={"profile": "my-desk"}).json()
    assert session["settings"]["profile"] == "my-desk"
    assert session["settings"]["asr_model"] == "small"
    assert session["settings"]["context_utterances"] == 12

    assert client.delete("/api/profiles/my-desk").status_code == 204
    assert [item["id"] for item in client.get("/api/profiles").json()["profiles"]] == [
        "balanced",
        "apple-speech",
        "low-latency",
        "german-office",
        "german-realtime",
        "parakeet",
        "gemma-local",
        "quality-review",
        "gemma-quality",
        "qwen-local",
        "granite-german",
        "digest",
        "capture-only",
        "offline-demo",
    ]


def test_custom_profile_keeps_digest_cadence(client: TestClient) -> None:
    created = client.post(
        "/api/profiles",
        json={
            "id": "digest-local",
            "name": "Digest Local",
            "pipeline": "digest",
            "reason_every": 4,
        },
    )
    assert created.status_code == 201
    assert created.json()["pipeline_config"]["reason_every"] == 4

    session = client.post("/api/sessions", json={"profile": "digest-local"}).json()
    assert session["settings"]["reason_every"] == 4


def test_custom_profile_validation(client: TestClient) -> None:
    assert client.post("/api/profiles", json={"id": "Balanced", "name": "Bad"}).status_code == 422
    assert (
        client.post("/api/profiles", json={"id": "balanced", "name": "Reserved"}).status_code == 409
    )


def test_built_in_profile_cannot_be_deleted(client: TestClient) -> None:
    assert client.delete("/api/profiles/balanced").status_code == 409
    assert client.delete("/api/profiles/nope").status_code == 404


def test_custom_profile_is_persisted_in_the_data_dir(client: TestClient, settings) -> None:
    client.post("/api/profiles", json={"id": "kept", "name": "Kept"})
    assert (settings.data_dir / "profiles.json").exists()


def test_diagnostics_exposes_runtime_and_recording_state(client: TestClient) -> None:
    response = client.get("/api/diagnostics")
    assert response.status_code == 200
    payload = response.json()
    assert payload["version"]
    assert payload["hub"]["sessions"] == 0
    assert payload["hub"]["pool"] == []
    assert payload["recordings"]["files"] == 0
    assert payload["ollama"]["loaded"] == []
