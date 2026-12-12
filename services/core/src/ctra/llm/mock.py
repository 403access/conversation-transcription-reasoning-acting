from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Any


class MockReasoner:
    """Deterministic local stand-in for Ollama.

    Produces a short reflection and, when the transcript mentions reminders or
    tasks, a matching action block. Used by tests and by `auto` mode when Ollama
    is not running.
    """

    engine = "mock"
    model = "mock-reasoner-1"

    async def stream_chat(self, messages: list[dict[str, Any]]) -> AsyncIterator[str]:
        transcript = ""
        for message in reversed(messages):
            if message.get("role") == "user":
                transcript = str(message.get("content", ""))
                break

        snippet = _last_line(transcript)
        lowered = transcript.lower()
        response = (
            "The conversation is still local: the transcript above came straight from the "
            f'microphone and no request left this machine. The latest point was: "{snippet}". '
            "Next step is to keep the vertical slice green and record the remaining latency budget."
        )
        actions: list[dict[str, Any]] = [
            {"type": "note.add", "payload": {"text": f"Key point: {snippet}"}}
        ]
        if any(word in lowered for word in ("task", "remind", "todo", "follow up", "follow-up")):
            actions.append(
                {
                    "type": "task.create",
                    "payload": {"title": "Follow up on the live transcript action item"},
                }
            )
            response += " I also queued a follow-up task."

        block = "```actions\n" + json.dumps(actions) + "\n```"
        for token in _tokenize(response):
            await asyncio.sleep(0.004)
            yield token
        await asyncio.sleep(0.004)
        yield "\n\n" + block

    async def close(self) -> None:
        return None


def _last_line(transcript: str) -> str:
    import re

    lines = [line.strip() for line in transcript.splitlines() if line.strip()]
    spoken = [line for line in lines if re.match(r"^\[\d+(?:\.\d+)?s\]", line)]
    if not spoken:
        return "no speech yet"
    last = re.sub(r"^\[\d+(?:\.\d+)?s\]\s*", "", spoken[-1])
    return last[:180]


def _tokenize(text: str) -> list[str]:
    words = text.split(" ")
    return [word + (" " if index < len(words) - 1 else "") for index, word in enumerate(words)]
