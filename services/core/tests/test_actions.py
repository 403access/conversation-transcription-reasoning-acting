from __future__ import annotations

from ctra.actions import ActionExecutor
from ctra.llm.parse import split_actions
from ctra.store import Store


def make_store(tmp_path) -> Store:
    return Store(tmp_path / "test.db")


def test_note_action_creates_artifact(tmp_path) -> None:
    store = make_store(tmp_path)
    session = store.create_session("t", {"auto_reason": False})
    action = store.add_action(session["id"], "note.add", {"text": "hello"})
    result = ActionExecutor(store).execute(
        session["id"], action["id"], "note.add", {"text": "hello"}
    )

    assert result.status == "executed"
    assert result.artifact is not None
    assert result.artifact["kind"] == "note"
    assert store.list_artifacts(session["id"])[0]["payload"]["text"] == "hello"


def test_task_action_creates_task(tmp_path) -> None:
    store = make_store(tmp_path)
    session = store.create_session("t", {})
    result = ActionExecutor(store).execute(
        session["id"], "a_1", "task.create", {"title": "Follow up"}
    )
    assert result.status == "executed"
    assert result.artifact is not None
    assert result.artifact["payload"]["status"] == "todo"


def test_invalid_actions_are_rejected(tmp_path) -> None:
    store = make_store(tmp_path)
    session = store.create_session("t", {})
    executor = ActionExecutor(store)
    assert executor.execute(session["id"], "a_1", "shell.exec", {}).status == "rejected"
    assert executor.execute(session["id"], "a_2", "note.add", {}).status == "rejected"
    assert executor.execute(session["id"], "a_3", "task.create", {"title": ""}).status == "rejected"
    assert store.list_artifacts(session["id"]) == []


def test_split_actions_extracts_and_cleans() -> None:
    raw = 'Here is the plan.\n\n```actions\n[{"type": "note.add", "payload": {"text": "x"}}]\n```\n'
    text, actions = split_actions(raw)
    assert text == "Here is the plan."
    assert actions == [{"type": "note.add", "payload": {"text": "x"}}]


def test_split_actions_keeps_malformed_blocks() -> None:
    raw = "Prose\n```actions\nnot json\n```"
    text, actions = split_actions(raw)
    assert actions == []
    assert "not json" in text
