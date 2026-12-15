"""Deterministic weighted ROVER-style fusion for ensemble transcription."""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass

_TOKEN_RE = re.compile(r"\w+(?:['’\-]\w+)*|[^\w\s]", re.UNICODE)

# Inverse-WER weights from the 500-clip accuracy benchmark (large-v3 = 1.0).
DEFAULT_MODEL_WEIGHTS: dict[str, float] = {
    "large-v3": 1.0,
    "large-v3-turbo": 0.97,
    "medium": 0.84,
    "small": 0.66,
    "parakeet-tdt-0.6b-v3": 0.65,
    "apple-speech": 0.60,
    "base": 0.46,
    "tiny": 0.34,
    "base.en": 0.25,
    "tiny.en": 0.10,
    "vosk-model-small-en-us-0.15": 0.35,
}


def model_weight(model: str) -> float:
    return DEFAULT_MODEL_WEIGHTS.get(model, 0.5)


@dataclass(frozen=True, slots=True)
class FusionCandidate:
    model: str
    text: str
    weight: float = 1.0
    error: str | None = None
    latency_ms: int | None = None


@dataclass(frozen=True, slots=True)
class FusionResult:
    text: str
    candidates: tuple[dict[str, object], ...]
    primary_agreement: bool


def _tokens(text: str) -> list[tuple[str, str]]:
    """Return (vote key, display token) pairs."""
    result: list[tuple[str, str]] = []
    for token in _TOKEN_RE.findall(text):
        if re.fullmatch(r"\w+", token, re.UNICODE):
            result.append((token.casefold(), token))
        elif re.fullmatch(r"['’\-]", token):
            continue
        else:
            result.append((token, token))
    return result


def _join(tokens: list[str]) -> str:
    text = ""
    for token in tokens:
        if token and token[0] in ".,!?;:%)]}":
            text += token
        else:
            text += (" " if text else "") + token
    return text.strip()


def _align(reference: list[str], hypothesis: list[str]) -> list[tuple[str, int | None, int | None]]:
    """Needleman-Wunsch alignment; returns (op, ref_idx, hyp_idx) with op in M/S/I/D."""
    n, m = len(reference), len(hypothesis)
    dp = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        dp[i][0] = i
    for j in range(1, m + 1):
        dp[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            cost = 0 if reference[i - 1] == hypothesis[j - 1] else 1
            dp[i][j] = min(
                dp[i - 1][j - 1] + cost,
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
            )
    ops: list[tuple[str, int | None, int | None]] = []
    i, j = n, m
    while i > 0 or j > 0:
        if i > 0 and j > 0:
            cost = 0 if reference[i - 1] == hypothesis[j - 1] else 1
            if dp[i][j] == dp[i - 1][j - 1] + cost:
                ops.append(("M" if cost == 0 else "S", i - 1, j - 1))
                i -= 1
                j -= 1
                continue
        if i > 0 and dp[i][j] == dp[i - 1][j] + 1:
            ops.append(("D", i - 1, None))
            i -= 1
        else:
            ops.append(("I", None, j - 1))
            j -= 1
    ops.reverse()
    return ops


def fuse_candidates(
    candidates: Sequence[FusionCandidate],
    *,
    primary_model: str | None = None,
) -> FusionResult:
    """Vote word-by-word across successful candidates.

    Candidates are aligned incrementally against the current consensus. Each
    slot keeps the weighted vote per token; the highest weight wins and ties
    prefer the primary model's text, then the earlier candidate.
    """
    serialized = tuple(
        {
            "model": c.model,
            "text": c.text,
            "weight": c.weight,
            "error": c.error,
            "latency_ms": c.latency_ms,
        }
        for c in candidates
    )
    valid = [c for c in candidates if not c.error and c.text.strip()]
    if not valid:
        return FusionResult(text="", candidates=serialized, primary_agreement=False)

    # Primary first for deterministic tie-breaking; remaining by weight desc.
    ordered = sorted(
        valid,
        key=lambda c: (
            0 if primary_model and c.model == primary_model else 1,
            -c.weight,
            c.model,
        ),
    )
    primary = next((c for c in ordered if primary_model and c.model == primary_model), ordered[0])
    primary_valid = primary_model is None or primary.model == primary_model
    primary_tokens = _tokens(primary.text)
    slots: list[dict[str, float]] = []
    displays: list[dict[str, str]] = []
    for key, display in primary_tokens:
        slots.append({key: primary.weight})
        displays.append({key: display})

    for candidate in ordered[1:]:
        tokens = _tokens(candidate.text)
        consensus = [max(slot.items(), key=lambda item: item[1])[0] for slot in slots]
        ops = _align(consensus, [key for key, _ in tokens])
        # Simpler forward rebuild using aligned slots:
        new_slots: list[dict[str, float]] = []
        new_displays: list[dict[str, str]] = []
        cursor = 0
        for op, ref_idx, hyp_idx in ops:
            if op in {"M", "S", "D"} and ref_idx is not None:
                while cursor < ref_idx:
                    key = consensus[cursor]
                    new_slots.append({key: slots[cursor][key]})
                    new_displays.append({key: displays[cursor][key]})
                    cursor += 1
                slot = dict(slots[ref_idx])
                disp = dict(displays[ref_idx])
                if op in {"M", "S"} and hyp_idx is not None:
                    key, display = tokens[hyp_idx]
                    slot[key] = slot.get(key, 0.0) + candidate.weight
                    disp.setdefault(key, display)
                new_slots.append(slot)
                new_displays.append(disp)
                cursor = ref_idx + 1
            elif op == "I" and hyp_idx is not None:
                key, display = tokens[hyp_idx]
                new_slots.append({key: candidate.weight})
                new_displays.append({key: display})
        while cursor < len(slots):
            key = consensus[cursor]
            new_slots.append({key: slots[cursor][key]})
            new_displays.append({key: displays[cursor][key]})
            cursor += 1
        slots, displays = new_slots, new_displays

    output_tokens: list[str] = []
    for slot, disp in zip(slots, displays, strict=True):
        winner = max(slot.items(), key=lambda item: item[1])[0]
        output_tokens.append(disp.get(winner, winner))
    text = _join(output_tokens)
    return FusionResult(
        text=text,
        candidates=serialized,
        primary_agreement=(primary_valid and text.casefold() == primary.text.strip().casefold()),
    )
