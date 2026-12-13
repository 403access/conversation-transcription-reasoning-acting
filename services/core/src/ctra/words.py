"""Word-level timings for transcript playback.

ASR engines may return real word timestamps (faster-whisper) or only text
(mock, sherpa, older sessions). Every utterance still needs clickable words, so
this module aligns engine timings when possible and otherwise distributes the
utterance duration across its words by length.
"""

from __future__ import annotations

import re
from collections.abc import Sequence

from ctra.asr.base import WordTiming

_WHITESPACE_RE = re.compile(r"\S+")


def split_words(text: str) -> list[str]:
    """Split transcript text into display tokens without losing punctuation."""
    return _WHITESPACE_RE.findall(text)


def _key(token: str) -> str:
    return "".join(char.lower() for char in token if char.isalnum())


def _aligned_words(tokens: Sequence[str], words: Sequence[WordTiming]) -> list[WordTiming] | None:
    """Return engine words when they map one-to-one onto display tokens."""
    timed = [word for word in words if _key(word.text)]
    if len(timed) != len(tokens):
        return None
    if [_key(word.text) for word in timed] != [_key(token) for token in tokens]:
        return None
    # Punctuation-only display tokens cannot be matched to speech at word level.
    if any(not _key(token) for token in tokens):
        return None
    return timed


def _estimate_words(text: str, start_ms: int, end_ms: int) -> list[dict[str, int | str]]:
    tokens = split_words(text)
    if not tokens:
        return []
    span = max(0, end_ms - start_ms)
    weights = [len(token) + 1 for token in tokens]
    total = sum(weights) or 1
    result: list[dict[str, int | str]] = []
    elapsed = 0
    for index, (token, weight) in enumerate(zip(tokens, weights, strict=True)):
        word_start = start_ms + round(elapsed / total * span)
        elapsed += weight
        word_end = end_ms if index == len(tokens) - 1 else start_ms + round(elapsed / total * span)
        result.append({"text": token, "start_ms": word_start, "end_ms": max(word_start, word_end)})
    return result


def _apply_engine_words(
    tokens: Sequence[str],
    words: Sequence[WordTiming],
    start_ms: int,
    end_ms: int,
) -> list[dict[str, int | str]]:
    span = max(0, end_ms - start_ms)
    cursor = start_ms
    result: list[dict[str, int | str]] = []
    for token, word in zip(tokens, words, strict=True):
        word_start = start_ms + min(max(0, word.start_ms), span)
        word_end = start_ms + min(max(0, word.end_ms), span)
        word_start = max(cursor, word_start)
        word_end = max(word_start, word_end)
        result.append({"text": token, "start_ms": word_start, "end_ms": word_end})
        cursor = word_end
    return result


def word_timings(
    text: str,
    words: Sequence[WordTiming],
    start_ms: int,
    end_ms: int,
) -> list[dict[str, int | str]]:
    """Absolute word spans for one utterance, ready to persist and serve.

    Engine timings are relative to the utterance audio. They are used only when
    their token sequence matches the display text; otherwise a deterministic
    length-weighted estimate keeps every word playable.
    """
    tokens = split_words(text)
    if not tokens:
        return []
    start_ms = max(0, start_ms)
    end_ms = max(start_ms, end_ms)
    aligned = _aligned_words(tokens, words)
    if aligned is not None:
        return _apply_engine_words(tokens, aligned, start_ms, end_ms)
    return _estimate_words(text, start_ms, end_ms)
