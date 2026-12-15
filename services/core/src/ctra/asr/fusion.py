"""Deterministic weighted ROVER-style fusion for ensemble transcription."""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass

_TOKEN_RE = re.compile(r"\w+", re.UNICODE)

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
    "vosk-model-small-en-us-0.15": 0.12,
    "cohere-transcribe-14-lang": 0.65,
}

# Per-language calibration overrides measured on the German slice. Other
# languages fall back to the global weights above.
LANGUAGE_MODEL_WEIGHTS: dict[str, dict[str, float]] = {
    "de": {
        "apple-speech": 0.85,
        "cohere-transcribe-14-lang": 1.45,
        "large-v3-turbo": 0.68,
        "parakeet-tdt-0.6b-v3": 1.0,
        "medium": 0.85,
    },
}

# Apple Speech primary fast pool: measured 4.94% WER on the 253-clip German
# slice; every member has an RTF > 1 on the stored benchmark.
GERMAN_REALTIME_ENSEMBLE_POOL: tuple[str, ...] = (
    "apple-speech",
    "cohere-transcribe-14-lang",
    "large-v3-turbo",
    "parakeet-tdt-0.6b-v3",
    "medium",
)

# Accuracy-first German pool: measured 4.82% WER on the same slice.
GERMAN_ENSEMBLE_POOL: tuple[str, ...] = (
    "large-v3",
    "large-v3-turbo",
    "apple-speech",
    "cohere-transcribe-14-lang",
)


# A slot inserted by candidates that is absent from the primary still needs at
# least half of the valid candidates' total weight to survive. Without this,
# weak models inject spurious words into every fused utterance.
INSERTION_CONFIDENCE = 0.5


def model_weight(model: str, language: str | None = None) -> float:
    if language:
        code = language.split("-", 1)[0].lower()
        override = LANGUAGE_MODEL_WEIGHTS.get(code, {}).get(model)
        if override is not None:
            return override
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
    """Return (vote key, display token) pairs.

    Voting and alignment use only ``\\w+`` word tokens, matching WER tokenisation
    so hyphenated/apostrophe compounds and punctuation cannot skew slots.
    Display tokens keep adjacent punctuation for readable output.
    """
    matches = list(_TOKEN_RE.finditer(text))
    if not matches:
        return []
    result: list[tuple[str, str]] = []
    for index, match in enumerate(matches):
        word = match.group()
        start, end = match.span()
        prefix = ""
        suffix = ""
        if index == 0:
            before = text[:start]
            cut = len(before)
            while cut > 0 and not before[cut - 1].isspace():
                cut -= 1
            prefix = before[cut:]
        else:
            gap = text[matches[index - 1].end() : start]
            if gap:
                if any(ch.isspace() for ch in gap):
                    last_space = max(i for i, ch in enumerate(gap) if ch.isspace())
                    tail = gap[last_space + 1 :]
                    if tail and all(not ch.isalnum() for ch in tail):
                        prefix = tail
                elif all(not ch.isalnum() for ch in gap):
                    prefix = gap
        next_start = matches[index + 1].start() if index + 1 < len(matches) else len(text)
        between = text[end:next_start]
        if between:
            if any(ch.isspace() for ch in between):
                first_space = min(i for i, ch in enumerate(between) if ch.isspace())
                head = between[:first_space]
                if head and all(not ch.isalnum() for ch in head):
                    suffix = head
            elif index + 1 == len(matches):
                suffix = between
        result.append((word.casefold(), f"{prefix}{word}{suffix}"))
    return result


def _join(tokens: list[str]) -> str:
    text = ""
    for token in tokens:
        if not token:
            continue
        if text and token[0] not in ".,!?;:%)]}'’-":
            text += " "
        text += token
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
    slot keeps weighted votes for tokens plus a deletion vote (``None``) when a
    later candidate omits the slot's word. The highest non-deletion weight
    wins; deletion wins only when strictly heavier than the best token, and
    inserted slots absent from the primary need at least half the total valid
    candidate weight (``INSERTION_CONFIDENCE``) to survive. Ties prefer the
    primary model's text, then earlier candidates.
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
    slots: list[dict[str | None, float]] = []
    displays: list[dict[str, str]] = []
    is_primary_slot: list[bool] = []
    for key, display in primary_tokens:
        slots.append({key: primary.weight})
        displays.append({key: display})
        is_primary_slot.append(True)
    total_weight = sum(candidate.weight for candidate in ordered)

    for candidate in ordered[1:]:
        tokens = _tokens(candidate.text)
        consensus: list[str] = []
        for slot in slots:
            non_deleted = [(key, weight) for key, weight in slot.items() if key is not None]
            consensus.append(max(non_deleted, key=lambda item: item[1])[0] if non_deleted else "")
        ops = _align(consensus, [key for key, _ in tokens])
        new_slots: list[dict[str | None, float]] = []
        new_displays: list[dict[str, str]] = []
        new_primary: list[bool] = []
        cursor = 0
        for op, ref_idx, hyp_idx in ops:
            if op in {"M", "S", "D"} and ref_idx is not None:
                while cursor < ref_idx:
                    new_slots.append(dict(slots[cursor]))
                    new_displays.append(dict(displays[cursor]))
                    new_primary.append(is_primary_slot[cursor])
                    cursor += 1
                slot = dict(slots[ref_idx])
                disp = dict(displays[ref_idx])
                if op in {"M", "S"} and hyp_idx is not None:
                    key, display = tokens[hyp_idx]
                    slot[key] = slot.get(key, 0.0) + candidate.weight
                    disp.setdefault(key, display)
                elif op == "D":
                    slot[None] = slot.get(None, 0.0) + candidate.weight
                new_slots.append(slot)
                new_displays.append(disp)
                new_primary.append(is_primary_slot[ref_idx])
                cursor = ref_idx + 1
            elif op == "I" and hyp_idx is not None:
                key, display = tokens[hyp_idx]
                new_slots.append({key: candidate.weight})
                new_displays.append({key: display})
                new_primary.append(False)
        while cursor < len(slots):
            new_slots.append(dict(slots[cursor]))
            new_displays.append(dict(displays[cursor]))
            new_primary.append(is_primary_slot[cursor])
            cursor += 1
        slots, displays, is_primary_slot = new_slots, new_displays, new_primary

    output_tokens: list[str] = []
    for slot, disp, primary_slot in zip(slots, displays, is_primary_slot, strict=True):
        non_deleted = [(key, weight) for key, weight in slot.items() if key is not None]
        if not non_deleted:
            continue
        winner, winner_weight = max(non_deleted, key=lambda item: item[1])
        if slot.get(None, 0.0) > winner_weight:
            continue
        if (
            not primary_slot
            and total_weight > 0
            and winner_weight < INSERTION_CONFIDENCE * total_weight
        ):
            continue
        output_tokens.append(disp.get(winner, winner))
    text = _join(output_tokens)
    return FusionResult(
        text=text,
        candidates=serialized,
        primary_agreement=(primary_valid and text.casefold() == primary.text.strip().casefold()),
    )
