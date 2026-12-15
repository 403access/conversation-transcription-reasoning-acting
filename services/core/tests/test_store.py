from __future__ import annotations

import sqlite3
from pathlib import Path

from ctra.store import Store


def test_store_migrates_legacy_utterances_table(tmp_path: Path) -> None:
    path = tmp_path / "legacy.db"
    legacy = sqlite3.connect(path)
    legacy.executescript(
        """
        CREATE TABLE utterances (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          text TEXT NOT NULL,
          start_ms INTEGER NOT NULL,
          end_ms INTEGER NOT NULL,
          language TEXT,
          latency_ms INTEGER NOT NULL,
          created_at TEXT NOT NULL
        );
        """
    )
    legacy.commit()
    legacy.close()

    store = Store(path)
    session = store.create_session("Legacy session", {})
    row = store.add_utterance(
        session["id"],
        "hello",
        0,
        1000,
        "en",
        latency_ms=12,
        speaker="speaker-a",
    )

    assert row["speaker"] == "speaker-a"
    assert row["words"] is None
    assert store.list_utterances(session["id"])[0]["speaker"] == "speaker-a"
    store.close()


def test_store_round_trips_utterance_words(tmp_path: Path) -> None:
    store = Store(tmp_path / "words.db")
    session = store.create_session("Words", {})
    words = [
        {"text": "Hello", "start_ms": 100, "end_ms": 300},
        {"text": "world.", "start_ms": 310, "end_ms": 520},
    ]

    row = store.add_utterance(
        session["id"],
        "Hello world.",
        100,
        520,
        "en",
        latency_ms=15,
        words=words,
    )

    assert row["words"] == words
    assert store.snapshot(session["id"])["utterances"][0]["words"] == words
    store.close()


def test_store_migrates_metrics_columns(tmp_path: Path) -> None:
    path = tmp_path / "legacy-metrics.db"
    legacy = sqlite3.connect(path)
    legacy.executescript(
        """
        CREATE TABLE reasoning (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          trigger TEXT,
          prompt TEXT,
          text TEXT NOT NULL,
          engine TEXT NOT NULL,
          model TEXT NOT NULL,
          latency_ms INTEGER NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE actions (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          reasoning_id TEXT,
          type TEXT NOT NULL,
          payload TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'proposed',
          result TEXT,
          created_at TEXT NOT NULL
        );
        """
    )
    legacy.commit()
    legacy.close()

    store = Store(path)
    session = store.create_session("Legacy metrics", {})
    reasoning = store.add_reasoning(
        session["id"],
        "hello",
        "mock",
        "mock-reasoner-1",
        12,
        prompt_tokens=7,
        completion_tokens=3,
        total_tokens=10,
    )
    action = store.add_action(session["id"], "note.add", {"text": "hello"})
    updated = store.update_action(action["id"], "executed", {"ok": True}, latency_ms=4)

    assert reasoning["total_tokens"] == 10
    assert store.list_reasoning(session["id"])[0]["prompt_tokens"] == 7
    assert updated is not None
    assert updated["latency_ms"] == 4
    store.close()


def test_store_round_trips_ensemble_diagnostics(tmp_path: Path) -> None:
    store = Store(tmp_path / "ensemble.db")
    session = store.create_session("Ensemble", {})
    candidates = [
        {"model": "large-v3", "text": "hello world", "weight": 1.0, "latency_ms": 120},
        {"model": "small", "text": "hello word", "weight": 0.66, "error": None, "latency_ms": 40},
        {"model": "medium", "text": "", "weight": 0.84, "error": "timeout", "latency_ms": 500},
    ]

    row = store.add_utterance(
        session["id"],
        "hello world",
        0,
        1000,
        "en",
        latency_ms=130,
        candidates=candidates,
        fusion="rover",
    )

    assert row["fusion"] == "rover"
    assert row["candidates"] == candidates
    snapshot = store.snapshot(session["id"])
    assert snapshot["utterances"][0]["fusion"] == "rover"
    assert snapshot["utterances"][0]["candidates"] == candidates
    store.close()
