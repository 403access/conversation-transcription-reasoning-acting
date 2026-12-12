from __future__ import annotations

import asyncio
import json
import re
from collections.abc import AsyncIterator
from typing import Any

from ctra.llm.base import TokenUsage

RESPONSE_LANGUAGE = re.compile(r"Response language:\s*([a-z]{2}(?:-[a-z]{2})?)", re.IGNORECASE)


def _estimate_tokens(text: str) -> int:
    """Cheap tokenizer approximation for the mock engine."""
    if not text:
        return 0
    return max(1, (len(text) + 3) // 4)


class MockReasoner:
    """Deterministic local stand-in for Ollama.

    Produces a short reflection and, when the transcript mentions reminders or
    tasks, a matching action block. German sessions get a German reply and
    German action payloads. Used by tests and by `auto` mode when Ollama is not
    running.
    """

    engine = "mock"
    model = "mock-reasoner-1"

    def __init__(self) -> None:
        self.last_usage: TokenUsage | None = None

    async def stream_chat(self, messages: list[dict[str, Any]]) -> AsyncIterator[str]:
        self.last_usage = None
        transcript = ""
        for message in reversed(messages):
            if message.get("role") == "user":
                transcript = str(message.get("content", ""))
                break

        snippet = _last_line(transcript)
        lowered = transcript.lower()
        german = _is_german(transcript)

        if german:
            response = (
                "Die Unterhaltung bleibt lokal: Das Transkript oben kam direkt vom "
                "Mikrofon und keine Anfrage hat diesen Rechner verlassen. "
                f'Der letzte Punkt war: "{snippet}". '
                "Nächster Schritt: den vertikalen Slice grün halten und das verbleibende "
                "Latenzbudget festhalten."
            )
            actions: list[dict[str, Any]] = [
                {"type": "note.add", "payload": {"text": f"Kernpunkt: {snippet}"}}
            ]
            if any(
                word in lowered
                for word in ("aufgabe", "erinner", "todo", "follow-up", "follow up", "followup")
            ):
                actions.append(
                    {
                        "type": "task.create",
                        "payload": {"title": "Folgeaufgabe aus dem Live-Transkript erstellen"},
                    }
                )
                response += " Ich habe außerdem eine Folgeaufgabe angelegt."
        else:
            response = (
                "The conversation is still local: the transcript above came straight "
                f"from the microphone and no request left this machine. The latest point was: "
                f'"{snippet}". '
                "Next step is to keep the vertical slice green and record the remaining "
                "latency budget."
            )
            actions = [{"type": "note.add", "payload": {"text": f"Key point: {snippet}"}}]
            if any(
                word in lowered for word in ("task", "remind", "todo", "follow up", "follow-up")
            ):
                actions.append(
                    {
                        "type": "task.create",
                        "payload": {"title": "Follow up on the live transcript action item"},
                    }
                )
                response += " I also queued a follow-up task."

        block = "```actions\n" + json.dumps(actions, ensure_ascii=False) + "\n```"
        for token in _tokenize(response):
            await asyncio.sleep(0.004)
            yield token
        await asyncio.sleep(0.004)
        yield "\n\n" + block

        prompt_text = "".join(str(message.get("content", "")) for message in messages)
        completion_text = response + "\n\n" + block
        prompt_tokens = _estimate_tokens(prompt_text)
        completion_tokens = _estimate_tokens(completion_text)
        self.last_usage = TokenUsage(
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=prompt_tokens + completion_tokens,
        )

    async def close(self) -> None:
        return None


def _is_german(transcript: str) -> bool:
    match = RESPONSE_LANGUAGE.search(transcript)
    if match:
        return match.group(1).lower().startswith("de")
    return any(character in transcript for character in "äöüß")


def _last_line(transcript: str) -> str:
    lines = [line.strip() for line in transcript.splitlines() if line.strip()]
    spoken = [line for line in lines if re.match(r"^\[\d+(?:\.\d+)?s\]", line)]
    if not spoken:
        return "no speech yet"
    last = re.sub(r"^\[\d+(?:\.\d+)?s\]\s*", "", spoken[-1])
    return last[:180]


def _tokenize(text: str) -> list[str]:
    words = text.split(" ")
    return [word + (" " if index < len(words) - 1 else "") for index, word in enumerate(words)]
