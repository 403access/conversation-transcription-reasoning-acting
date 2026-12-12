from __future__ import annotations

import json
import re
from typing import Any

_ACTION_BLOCK = re.compile(r"```(?:actions|json)\s*(.+?)```", re.DOTALL)


def split_actions(text: str) -> tuple[str, list[dict[str, Any]]]:
    """Pull action blocks out of a model reply.

    Returns the prose with blocks removed plus every well-formed action object.
    Unknown or malformed content is left untouched so nothing is silently lost.
    """
    actions: list[dict[str, Any]] = []

    def replace(match: re.Match[str]) -> str:
        raw = match.group(1).strip()
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            return match.group(0)
        if isinstance(data, dict):
            data = data.get("actions", [])
        if not isinstance(data, list):
            return match.group(0)
        found = [
            item for item in data if isinstance(item, dict) and isinstance(item.get("type"), str)
        ]
        if not found:
            return match.group(0)
        actions.extend(found)
        return ""

    cleaned = _ACTION_BLOCK.sub(replace, text)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned, actions
