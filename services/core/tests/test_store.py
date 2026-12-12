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
    assert store.list_utterances(session["id"])[0]["speaker"] == "speaker-a"
    store.close()
