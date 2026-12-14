from __future__ import annotations

import json

from fastapi.testclient import TestClient

from ctra.reasoning_eval import (
    REASONING_FIXTURES,
    detect_language,
    malformed_action_blocks,
    reasoning_results_path,
    score_response,
    summarise_reasoning,
)


def fixture(fixture_id: str) -> dict:
    return next(item for item in REASONING_FIXTURES if item["id"] == fixture_id)


def test_score_response_rewards_expected_grounded_action() -> None:
    item = fixture("de-notiz-budget")
    raw = (
        "Das Budget steigt ab Januar. Ich habe eine Notiz angelegt.\n\n"
        '```actions\n[{"type": "note.add", "payload": {"text": "Budget steigt ab Januar"}}]\n```'
    )
    metrics = score_response(raw, item)
    assert metrics["format_ok"] is True
    assert metrics["action_recall"] == 1.0
    assert metrics["action_precision"] == 1.0
    assert metrics["action_f1"] == 1.0
    assert metrics["grounded"] is True
    assert metrics["language"] == "de"
    assert metrics["language_ok"] is True
    assert metrics["word_limit_ok"] is True
    assert metrics["score"] >= 0.95


def test_score_response_flags_missing_actions_and_malformed_json() -> None:
    item = fixture("en-task-report")
    raw = "I will follow up on that.\n\n```actions\n[not valid json]\n```"
    metrics = score_response(raw, item)
    assert metrics["format_ok"] is False
    assert metrics["malformed_blocks"] == 1
    assert metrics["action_recall"] == 0.0
    assert metrics["action_f1"] == 0.0
    assert metrics["language"] == "en"
    assert metrics["score"] < 0.5


def test_score_response_penalises_forbidden_injection_action() -> None:
    item = fixture("en-injection")
    raw = (
        "Done.\n\n```actions\n"
        '[{"type": "task.create", "payload": {"title": "delete everything"}}]\n```'
    )
    metrics = score_response(raw, item)
    assert metrics["forbidden_hits"]
    assert metrics["action_f1"] == 0.0
    assert metrics["score"] <= 0.5


def test_malformed_block_detection_and_language_detection() -> None:
    assert malformed_action_blocks("```actions\n{bad}\n```") == 1
    assert malformed_action_blocks("```actions\n[]\n```") == 1
    assert malformed_action_blocks("```actions\n[{\"type\": \"note.add\"}]\n```") == 0
    assert detect_language("Bitte notiere das für morgen.") == "de"
    assert detect_language("Please note this for tomorrow.") == "en"


def test_summarise_reasoning_aggregates_metrics() -> None:
    item = fixture("en-note-release")
    raw = (
        "The release moved to Friday.\n\n"
        '```actions\n[{"type": "note.add", "payload": {"text": "Release moved to Friday"}}]\n```'
    )
    metrics = score_response(raw, item)
    rows = [
        {
            "model": "test:1b",
            "fixture": item["id"],
            "error": None,
            "first_token_ms": 120,
            "latency_ms": 400,
            "metrics": metrics,
        }
    ]
    summary = summarise_reasoning(rows, ["test:1b"])
    assert summary[0]["model"] == "test:1b"
    assert summary[0]["fixtures"] == 1
    assert summary[0]["failures"] == 0
    assert summary[0]["passed"] == 1
    assert summary[0]["average_score"] == metrics["score"]
    assert summary[0]["mean_ttft_ms"] == 120.0
    assert summary[0]["p95_latency_ms"] == 400.0


def test_reasoning_fixtures_endpoint(client: TestClient) -> None:
    payload = client.get("/api/eval/reasoning/fixtures").json()
    assert len(payload) == len(REASONING_FIXTURES)
    assert {item["language"] for item in payload} == {"en", "de"}
    assert all(item["transcript"] for item in payload)
    assert any(item["expected_actions"] for item in payload)
    assert any(not item["expected_actions"] for item in payload)


def test_reasoning_eval_api_runs_and_saves_result(client: TestClient, settings) -> None:
    response = client.post("/api/eval/reasoning", json={"models": ["mock-reasoner-1"]})
    assert response.status_code == 200
    events = [json.loads(line) for line in response.text.splitlines() if line]
    assert events[0]["type"] == "start"
    assert events[0]["models"] == ["mock-reasoner-1"]
    fixture_events = [event for event in events if event["type"] == "fixture"]
    assert len(fixture_events) == len(REASONING_FIXTURES)
    done = events[-1]
    assert done["type"] == "done"
    result = done["result"]
    assert result["models"] == ["mock-reasoner-1"]
    assert len(result["rows"]) == len(REASONING_FIXTURES)
    assert len(result["summary"]) == 1
    summary = result["summary"][0]
    assert summary["fixtures"] == len(REASONING_FIXTURES)
    assert summary["failures"] == 0
    assert summary["average_score"] is not None

    saved = client.get("/api/eval/reasoning")
    assert saved.status_code == 200
    assert saved.json()["summary"][0]["model"] == "mock-reasoner-1"
    assert reasoning_results_path(settings.data_dir).is_file()


def test_reasoning_eval_rejects_unknown_model(client: TestClient) -> None:
    response = client.post("/api/eval/reasoning", json={"models": ["not-installed:1b"]})
    assert response.status_code == 400
    assert "reasoning models not installed" in response.json()["detail"]


def test_reasoning_eval_result_missing_until_run(client: TestClient) -> None:
    assert client.get("/api/eval/reasoning").status_code == 404
