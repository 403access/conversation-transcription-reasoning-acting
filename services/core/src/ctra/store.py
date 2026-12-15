from __future__ import annotations

import contextlib
import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCHEMA = """
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'idle',
  settings TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS utterances (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  language TEXT,
  speaker TEXT,
  words TEXT,
  candidates TEXT,
  fusion TEXT,
  latency_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_utterances_session ON utterances(session_id, created_at);

CREATE TABLE IF NOT EXISTS reasoning (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  trigger TEXT,
  prompt TEXT,
  text TEXT NOT NULL,
  engine TEXT NOT NULL,
  model TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  total_tokens INTEGER,
  system_prompt TEXT,
  input TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reasoning_session ON reasoning(session_id, created_at);

CREATE TABLE IF NOT EXISTS actions (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  reasoning_id TEXT,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed',
  result TEXT,
  latency_ms INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_actions_session ON actions(session_id, created_at);

CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  action_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_artifacts_session ON artifacts(session_id, created_at);

CREATE TABLE IF NOT EXISTS benchmarks (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  models TEXT NOT NULL,
  language TEXT,
  reference TEXT,
  recording_ms INTEGER NOT NULL,
  segments INTEGER NOT NULL,
  results TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_benchmarks_session ON benchmarks(session_id, created_at);
"""

JSON_COLUMNS = {
    "settings": "settings",
    "payload": "payload",
    "result": "result",
    "models": "models",
    "results": "results",
    "words": "words",
    "candidates": "candidates",
}


def new_id(prefix: str = "") -> str:
    return f"{prefix}{uuid.uuid4().hex[:12]}"


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def _decode(row: sqlite3.Row) -> dict[str, Any]:
    item = dict(row)
    for key in JSON_COLUMNS:
        if key in item and item[key] is not None:
            with contextlib.suppress(TypeError, json.JSONDecodeError):
                item[key] = json.loads(item[key])
    return item


class Store:
    """Tiny SQLite-backed session store. A single process owns the connection."""

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA foreign_keys = ON")
        self._conn.executescript(SCHEMA)
        self._migrate()
        self._conn.commit()

    def _migrate(self) -> None:
        """Add columns introduced after the first schema revision."""
        utterance_columns = {
            row["name"] for row in self._conn.execute("PRAGMA table_info(utterances)").fetchall()
        }
        if "speaker" not in utterance_columns:
            self._conn.execute("ALTER TABLE utterances ADD COLUMN speaker TEXT")
        if "words" not in utterance_columns:
            self._conn.execute("ALTER TABLE utterances ADD COLUMN words TEXT")
        if "candidates" not in utterance_columns:
            self._conn.execute("ALTER TABLE utterances ADD COLUMN candidates TEXT")
        if "fusion" not in utterance_columns:
            self._conn.execute("ALTER TABLE utterances ADD COLUMN fusion TEXT")

        reasoning_columns = {
            row["name"] for row in self._conn.execute("PRAGMA table_info(reasoning)").fetchall()
        }
        for column in ("prompt_tokens", "completion_tokens", "total_tokens"):
            if column not in reasoning_columns:
                self._conn.execute(f"ALTER TABLE reasoning ADD COLUMN {column} INTEGER")
        for column in ("system_prompt", "input"):
            if column not in reasoning_columns:
                self._conn.execute(f"ALTER TABLE reasoning ADD COLUMN {column} TEXT")

        action_columns = {
            row["name"] for row in self._conn.execute("PRAGMA table_info(actions)").fetchall()
        }
        if "latency_ms" not in action_columns:
            self._conn.execute("ALTER TABLE actions ADD COLUMN latency_ms INTEGER")

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    # --- sessions -----------------------------------------------------
    def create_session(self, title: str, settings: dict[str, Any]) -> dict[str, Any]:
        now = utc_now()
        session_id = new_id("s_")
        with self._lock:
            self._conn.execute(
                "INSERT INTO sessions (id, title, status, settings, created_at, updated_at) "
                "VALUES (?, ?, 'idle', ?, ?, ?)",
                (session_id, title, json.dumps(settings), now, now),
            )
            self._conn.commit()
        return self.get_session(session_id)  # type: ignore[return-value]

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM sessions WHERE id = ?", (session_id,)
            ).fetchone()
        return _decode(row) if row else None

    def list_sessions(self, limit: int = 100) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT s.*,
                  (SELECT COUNT(*) FROM utterances u WHERE u.session_id = s.id) AS utterance_count,
                  (SELECT COUNT(*) FROM reasoning r WHERE r.session_id = s.id) AS reasoning_count,
                  (SELECT COUNT(*) FROM actions a WHERE a.session_id = s.id) AS action_count
                FROM sessions s
                ORDER BY s.updated_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [_decode(row) for row in rows]

    def update_session(
        self,
        session_id: str,
        *,
        title: str | None = None,
        settings: dict[str, Any] | None = None,
        status: str | None = None,
    ) -> dict[str, Any] | None:
        fields: list[str] = []
        values: list[Any] = []
        if title is not None:
            fields.append("title = ?")
            values.append(title)
        if settings is not None:
            fields.append("settings = ?")
            values.append(json.dumps(settings))
        if status is not None:
            fields.append("status = ?")
            values.append(status)
        if not fields:
            return self.get_session(session_id)
        fields.append("updated_at = ?")
        values.append(utc_now())
        values.append(session_id)
        with self._lock:
            self._conn.execute(f"UPDATE sessions SET {', '.join(fields)} WHERE id = ?", values)
            self._conn.commit()
        return self.get_session(session_id)

    def delete_session(self, session_id: str) -> bool:
        with self._lock:
            cursor = self._conn.execute("DELETE FROM sessions WHERE id = ?", (session_id,))
            self._conn.commit()
        return cursor.rowcount > 0

    # --- utterances ---------------------------------------------------
    def add_utterance(
        self,
        session_id: str,
        text: str,
        start_ms: int,
        end_ms: int,
        language: str | None,
        latency_ms: int,
        *,
        speaker: str | None = None,
        words: list[dict[str, Any]] | None = None,
        candidates: list[dict[str, Any]] | None = None,
        fusion: str | None = None,
    ) -> dict[str, Any]:
        row = {
            "id": new_id("u_"),
            "session_id": session_id,
            "text": text,
            "start_ms": start_ms,
            "end_ms": end_ms,
            "language": language,
            "speaker": speaker,
            "words": words,
            "candidates": candidates,
            "fusion": fusion,
            "latency_ms": latency_ms,
            "created_at": utc_now(),
        }
        with self._lock:
            self._conn.execute(
                "INSERT INTO utterances (id, session_id, text, start_ms, end_ms, language, "
                "speaker, words, candidates, fusion, latency_ms, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    row["id"],
                    session_id,
                    text,
                    start_ms,
                    end_ms,
                    language,
                    speaker,
                    json.dumps(words) if words is not None else None,
                    json.dumps(candidates) if candidates is not None else None,
                    fusion,
                    latency_ms,
                    row["created_at"],
                ),
            )
            self._conn.execute(
                "UPDATE sessions SET updated_at = ? WHERE id = ?", (row["created_at"], session_id)
            )
            self._conn.commit()
        return row

    def list_utterances(self, session_id: str, limit: int | None = None) -> list[dict[str, Any]]:
        query = "SELECT * FROM utterances WHERE session_id = ? ORDER BY created_at ASC, rowid ASC"
        params: list[Any] = [session_id]
        if limit is not None:
            query = (
                "SELECT * FROM (SELECT rowid AS _rid, * FROM utterances WHERE session_id = ? "
                "ORDER BY _rid DESC LIMIT ?) ORDER BY _rid ASC"
            )
            params.append(limit)
        with self._lock:
            rows = self._conn.execute(query, params).fetchall()
        return [_decode(row) for row in rows]

    # --- reasoning ----------------------------------------------------
    def add_reasoning(
        self,
        session_id: str,
        text: str,
        engine: str,
        model: str,
        latency_ms: int,
        *,
        trigger: str | None = None,
        prompt: str | None = None,
        reasoning_id: str | None = None,
        prompt_tokens: int | None = None,
        completion_tokens: int | None = None,
        total_tokens: int | None = None,
        system_prompt: str | None = None,
        input: str | None = None,
    ) -> dict[str, Any]:
        row = {
            "id": reasoning_id or new_id("r_"),
            "session_id": session_id,
            "trigger": trigger,
            "prompt": prompt,
            "text": text,
            "engine": engine,
            "model": model,
            "latency_ms": latency_ms,
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": total_tokens,
            "system_prompt": system_prompt,
            "input": input,
            "created_at": utc_now(),
        }
        with self._lock:
            self._conn.execute(
                "INSERT INTO reasoning (id, session_id, trigger, prompt, text, engine, model, "
                "latency_ms, prompt_tokens, completion_tokens, total_tokens, system_prompt, "
                "input, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    row["id"],
                    session_id,
                    trigger,
                    prompt,
                    text,
                    engine,
                    model,
                    latency_ms,
                    prompt_tokens,
                    completion_tokens,
                    total_tokens,
                    system_prompt,
                    input,
                    row["created_at"],
                ),
            )
            self._conn.execute(
                "UPDATE sessions SET updated_at = ? WHERE id = ?", (row["created_at"], session_id)
            )
            self._conn.commit()
        return row

    def list_reasoning(self, session_id: str, limit: int = 50) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM (SELECT rowid AS _rid, * FROM reasoning WHERE session_id = ? "
                "ORDER BY _rid DESC LIMIT ?) ORDER BY _rid ASC",
                (session_id, limit),
            ).fetchall()
        return [dict(row) for row in rows]

    # --- actions ------------------------------------------------------
    def add_action(
        self,
        session_id: str,
        action_type: str,
        payload: dict[str, Any],
        *,
        reasoning_id: str | None = None,
    ) -> dict[str, Any]:
        row = {
            "id": new_id("a_"),
            "session_id": session_id,
            "reasoning_id": reasoning_id,
            "type": action_type,
            "payload": payload,
            "status": "proposed",
            "result": None,
            "latency_ms": None,
            "created_at": utc_now(),
        }
        with self._lock:
            self._conn.execute(
                "INSERT INTO actions (id, session_id, reasoning_id, type, payload, status, "
                "result, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    row["id"],
                    session_id,
                    reasoning_id,
                    action_type,
                    json.dumps(payload),
                    "proposed",
                    None,
                    row["created_at"],
                ),
            )
            self._conn.commit()
        return row

    def update_action(
        self,
        action_id: str,
        status: str,
        result: dict[str, Any] | None,
        *,
        latency_ms: int | None = None,
    ) -> dict[str, Any] | None:
        with self._lock:
            self._conn.execute(
                "UPDATE actions SET status = ?, result = ?, latency_ms = ? WHERE id = ?",
                (
                    status,
                    json.dumps(result) if result is not None else None,
                    latency_ms,
                    action_id,
                ),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM actions WHERE id = ?", (action_id,)).fetchone()
        return _decode(row) if row else None

    def list_actions(self, session_id: str, limit: int = 100) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM (SELECT rowid AS _rid, * FROM actions WHERE session_id = ? "
                "ORDER BY _rid DESC LIMIT ?) ORDER BY _rid ASC",
                (session_id, limit),
            ).fetchall()
        return [_decode(row) for row in rows]

    # --- artifacts ----------------------------------------------------
    def add_artifact(
        self,
        session_id: str,
        kind: str,
        payload: dict[str, Any],
        *,
        action_id: str | None = None,
    ) -> dict[str, Any]:
        row = {
            "id": new_id("x_"),
            "session_id": session_id,
            "kind": kind,
            "payload": payload,
            "action_id": action_id,
            "created_at": utc_now(),
        }
        with self._lock:
            self._conn.execute(
                "INSERT INTO artifacts (id, session_id, kind, payload, action_id, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (
                    row["id"],
                    session_id,
                    kind,
                    json.dumps(payload),
                    action_id,
                    row["created_at"],
                ),
            )
            self._conn.commit()
        return row

    def list_artifacts(self, session_id: str, limit: int = 100) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM (SELECT rowid AS _rid, * FROM artifacts WHERE session_id = ? "
                "ORDER BY _rid DESC LIMIT ?) ORDER BY _rid ASC",
                (session_id, limit),
            ).fetchall()
        return [_decode(row) for row in rows]

    # --- benchmarks ---------------------------------------------------
    def add_benchmark(
        self,
        session_id: str,
        *,
        models: list[str],
        language: str | None,
        reference: str | None,
        recording_ms: int,
        segments: int,
        results: list[dict[str, Any]],
    ) -> dict[str, Any]:
        row = {
            "id": new_id("b_"),
            "session_id": session_id,
            "models": models,
            "language": language,
            "reference": reference,
            "recording_ms": recording_ms,
            "segments": segments,
            "results": results,
            "created_at": utc_now(),
        }
        with self._lock:
            self._conn.execute(
                "INSERT INTO benchmarks (id, session_id, models, language, reference, "
                "recording_ms, segments, results, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    row["id"],
                    session_id,
                    json.dumps(models),
                    language,
                    reference,
                    recording_ms,
                    segments,
                    json.dumps(results),
                    row["created_at"],
                ),
            )
            self._conn.execute(
                "UPDATE sessions SET updated_at = ? WHERE id = ?", (row["created_at"], session_id)
            )
            self._conn.commit()
        return row

    def list_benchmarks(self, session_id: str, limit: int = 20) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM (SELECT rowid AS _rid, * FROM benchmarks WHERE session_id = ? "
                "ORDER BY _rid DESC LIMIT ?) ORDER BY _rid ASC",
                (session_id, limit),
            ).fetchall()
        return [_decode(row) for row in rows]

    # --- aggregate ----------------------------------------------------
    def snapshot(self, session_id: str) -> dict[str, Any]:
        return {
            "session": self.get_session(session_id),
            "utterances": self.list_utterances(session_id),
            "reasoning": self.list_reasoning(session_id),
            "actions": self.list_actions(session_id),
            "artifacts": self.list_artifacts(session_id),
        }
