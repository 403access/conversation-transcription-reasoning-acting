"""Action execution for model-proposed tool calls."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from ctra.store import Store

ALLOWED_ACTION_TYPES = ("note.add", "task.create")


@dataclass(slots=True)
class ExecutionResult:
    status: str
    result: dict[str, Any]
    artifact: dict[str, Any] | None = None


class ActionExecutor:
    """Validates and executes the small, local action surface.

    Actions are intentionally boring: they can only write notes and tasks into
    the session store. Anything else is rejected and reported back to the UI.
    """

    def __init__(self, store: Store) -> None:
        self._store = store

    def execute(
        self,
        session_id: str,
        action_id: str,
        action_type: str,
        payload: dict[str, Any],
    ) -> ExecutionResult:
        if action_type not in ALLOWED_ACTION_TYPES:
            return ExecutionResult(
                status="rejected",
                result={"error": f"Unsupported action type: {action_type}"},
            )

        if action_type == "note.add":
            text = payload.get("text")
            if not isinstance(text, str) or not text.strip():
                return ExecutionResult(
                    status="rejected", result={"error": "note.add requires text"}
                )
            clean = text.strip()[:4000]
            artifact = self._store.add_artifact(
                session_id, "note", {"text": clean}, action_id=action_id
            )
            return ExecutionResult(
                status="executed", result={"note_id": artifact["id"]}, artifact=artifact
            )

        if action_type == "task.create":
            title = payload.get("title")
            if not isinstance(title, str) or not title.strip():
                return ExecutionResult(
                    status="rejected", result={"error": "task.create requires title"}
                )
            clean_title = title.strip()[:300]
            artifact = self._store.add_artifact(
                session_id,
                "task",
                {"title": clean_title, "status": "todo"},
                action_id=action_id,
            )
            return ExecutionResult(
                status="executed",
                result={"task_id": artifact["id"], "status": "todo"},
                artifact=artifact,
            )

        return ExecutionResult(status="rejected", result={"error": "Unreachable action branch"})
