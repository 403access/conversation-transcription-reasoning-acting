"""Offline ensemble simulation over stored ASR evaluation transcripts.

The accuracy page and ``scripts/eval_ensemble.py`` both replay stored rows
through the production weighted-ROVER fusion without loading audio or models.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Sequence
from typing import Any

from ctra.asr.catalog import COHERE_MODEL, VOSK_MODEL
from ctra.asr.fusion import (
    GERMAN_ENSEMBLE_POOL,
    GERMAN_REALTIME_ENSEMBLE_POOL,
    FusionCandidate,
    fuse_candidates,
    model_weight,
)
from ctra.benchmark import word_error_rate, words

ENSEMBLE_POOLS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("quality", ("large-v3", "large-v3-turbo", "parakeet-tdt-0.6b-v3")),
    ("balanced", ("medium", "parakeet-tdt-0.6b-v3", "apple-speech")),
    ("low-latency", ("small", "parakeet-tdt-0.6b-v3", "apple-speech")),
    ("english-vosk", ("large-v3", "parakeet-tdt-0.6b-v3", VOSK_MODEL)),
    ("german-realtime", GERMAN_REALTIME_ENSEMBLE_POOL),
    ("german", GERMAN_ENSEMBLE_POOL),
    ("all", ()),
)

DEFAULT_POOL_IDS = (
    "quality",
    "balanced",
    "low-latency",
    "english-vosk",
    "german-realtime",
    "german",
)


def _rows_by_fixture(result: dict[str, Any]) -> dict[str, dict[str, dict[str, Any]]]:
    grouped: dict[str, dict[str, dict[str, Any]]] = defaultdict(dict)
    for row in result.get("rows") or []:
        model = str(row.get("model") or "")
        fixture = str(row.get("fixture") or "")
        if model and fixture:
            grouped[fixture][model] = row
    return grouped


def full_coverage_models(result: dict[str, Any]) -> list[str]:
    """Models that have a row for every stored fixture (for all-model pools)."""
    fixtures = [
        str(fixture.get("id")) for fixture in result.get("fixtures") or [] if fixture.get("id")
    ]
    if not fixtures:
        return available_models(result)
    grouped = _rows_by_fixture(result)
    return [
        model
        for model in available_models(result)
        if all(model in grouped.get(fixture, {}) for fixture in fixtures)
    ]


def _fixture_meta(result: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {
        str(fixture.get("id")): fixture
        for fixture in result.get("fixtures") or []
        if fixture.get("id")
    }


def available_models(result: dict[str, Any]) -> list[str]:
    ordered = [str(model) for model in result.get("models") or []]
    for row in result.get("rows") or []:
        model = str(row.get("model") or "")
        if model and model not in ordered:
            ordered.append(model)
    return ordered


def _reference_words(row: dict[str, Any], reference: str) -> int:
    raw = row.get("reference_words")
    if isinstance(raw, (int, float)) and raw > 0:
        return int(raw)
    return len(words(reference))


def _language_key(fixture: dict[str, Any], row: dict[str, Any]) -> str:
    value = fixture.get("language") or row.get("language") or "auto"
    return str(value).split("-")[0]


def _aggregate(rows: Sequence[dict[str, Any]]) -> dict[str, Any]:
    total_words = 0
    rover_errors = 0.0
    oracle_errors = 0.0
    agreements = 0
    scored = 0
    for item in rows:
        ref_words = int(item.get("reference_words") or 0)
        if not ref_words or item.get("wer") is None:
            continue
        total_words += ref_words
        rover_errors += float(item["wer"]) * ref_words
        if item.get("best_single_wer") is not None:
            oracle_errors += float(item["best_single_wer"]) * ref_words
        if item.get("primary_agreement"):
            agreements += 1
        scored += 1
    return {
        "clips": scored,
        "reference_words": total_words,
        "wer": round(rover_errors / total_words, 4) if total_words else None,
        "oracle": round(oracle_errors / total_words, 4) if total_words else None,
        "primary_agreement_rate": round(agreements / scored, 4) if scored else None,
    }


def _pool_members(pool: tuple[str, ...], available: list[str]) -> list[str]:
    if not pool:
        return list(available)
    return [model for model in pool if model in available]


def simulate_selection(
    result: dict[str, Any],
    models: Sequence[str],
    *,
    primary: str | None = None,
) -> dict[str, Any]:
    """Fuse the stored transcripts of ``models`` and compare with single models."""
    available = available_models(result)
    chosen: list[str] = []
    for model in models:
        name = str(model).strip()
        if name in available and name not in chosen:
            chosen.append(name)
    if not chosen:
        raise ValueError("select at least one model present in the stored evaluation")
    primary_model = primary if primary in chosen else chosen[0]
    grouped = _rows_by_fixture(result)
    fixtures = _fixture_meta(result)
    rows: list[dict[str, Any]] = []
    model_errors: dict[str, float] = defaultdict(float)
    model_words: dict[str, int] = defaultdict(int)

    for fixture_id in sorted(grouped):
        by_model = grouped[fixture_id]
        fixture = fixtures.get(fixture_id, {})
        selected_rows = [by_model[model] for model in chosen if model in by_model]
        if not selected_rows or any(model not in by_model for model in chosen):
            continue
        reference = str(
            fixture.get("reference")
            or next(
                (row.get("reference") for row in selected_rows if row.get("reference")),
                "",
            )
            or ""
        )
        ref_words = _reference_words(selected_rows[0], reference)
        language_value = fixture.get("language") or selected_rows[0].get("language")
        language_code = str(language_value).split("-", 1)[0] if language_value else None
        candidates: list[dict[str, Any]] = []
        for model in chosen:
            row = by_model.get(model)
            if row is None:
                continue
            error = row.get("error")
            text = str(row.get("transcript") or "")
            wer = row.get("wer")
            if wer is not None and ref_words:
                model_errors[model] += float(wer) * ref_words
                model_words[model] += ref_words
            candidates.append(
                {
                    "model": model,
                    "text": text,
                    "weight": model_weight(model, language_code),
                    "wer": wer,
                    "error": error,
                    "p95_ms": row.get("p95_ms"),
                    "engine": row.get("engine"),
                }
            )
        successful = [
            row for row in selected_rows if not row.get("error") and row.get("transcript")
        ]
        fused = fuse_candidates(
            [
                FusionCandidate(
                    model=model,
                    text=str(by_model[model].get("transcript") or ""),
                    weight=model_weight(model, language_code),
                    error=by_model[model].get("error"),
                )
                for model in chosen
                if model in by_model
            ],
            primary_model=primary_model,
        )
        fused_wer = (
            word_error_rate(reference, fused.text) if successful and reference.strip() else None
        )
        scored_rows = [row for row in selected_rows if row.get("wer") is not None]
        best_row = (
            min(
                scored_rows,
                key=lambda row: (float(row["wer"]), chosen.index(row["model"])),
            )
            if scored_rows
            else None
        )
        rows.append(
            {
                "fixture": fixture_id,
                "profile": fixture.get("profile") or selected_rows[0].get("profile"),
                "language": fixture.get("language") or selected_rows[0].get("language"),
                "duration_s": fixture.get("duration_s"),
                "reference": reference,
                "reference_words": ref_words,
                "transcript": fused.text,
                "wer": round(fused_wer, 4) if fused_wer is not None else None,
                "oracle": round(float(best_row["wer"]), 4) if best_row else None,
                "best_single_wer": round(float(best_row["wer"]), 4) if best_row else None,
                "best_single_model": best_row.get("model") if best_row else None,
                "primary_agreement": fused.primary_agreement,
                "candidates": candidates,
            }
        )

    aggregate = _aggregate(rows)
    totals = _totals(
        [{"wer": row["wer"], "reference_words": row["reference_words"]} for row in rows]
    )
    best_single_model = min(
        (model for model in chosen if model_words[model]),
        key=lambda model: model_errors[model] / model_words[model],
        default=None,
    )
    best_single_wer = (
        round(model_errors[best_single_model] / model_words[best_single_model], 4)
        if best_single_model
        else None
    )
    rover_wer = aggregate["wer"]
    gain = (
        round(best_single_wer - rover_wer, 4)
        if best_single_wer is not None and rover_wer is not None
        else None
    )
    profile_breakdown = _breakdown(rows, lambda row: str(row.get("profile") or "unknown"))
    language_breakdown = _breakdown(
        rows,
        lambda row: _language_key({"language": row.get("language")}, row),
    )
    return {
        "models": chosen,
        "primary": primary_model,
        "metrics": {
            **aggregate,
            "rover": rover_wer,
            "best_single": best_single_wer,
            "best_single_model": best_single_model,
            "gain": gain,
            "totals": totals,
        },
        "breakdown": {
            "profile": profile_breakdown,
            "language": language_breakdown,
        },
        "rows": rows,
    }


def _totals(rows: Sequence[dict[str, Any]]) -> dict[str, Any]:
    total_words = sum(
        int(row.get("reference_words") or 0) for row in rows if row.get("wer") is not None
    )
    errors = sum(
        float(row["wer"]) * int(row.get("reference_words") or 0)
        for row in rows
        if row.get("wer") is not None
    )
    return {
        "clips": sum(1 for row in rows if row.get("wer") is not None),
        "reference_words": total_words,
        "wer": round(errors / total_words, 4) if total_words else None,
    }


def _breakdown(rows: Sequence[dict[str, Any]], key_fn) -> list[dict[str, Any]]:
    buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        buckets[key_fn(row)].append(row)
    output: list[dict[str, Any]] = []
    for key in sorted(buckets):
        items = buckets[key]
        scored = [item for item in items if item.get("wer") is not None]
        total_words = sum(int(item.get("reference_words") or 0) for item in scored)
        errors = sum(float(item["wer"]) * int(item.get("reference_words") or 0) for item in scored)
        oracle_errors = sum(
            float(item["best_single_wer"]) * int(item.get("reference_words") or 0)
            for item in scored
            if item.get("best_single_wer") is not None
        )
        output.append(
            {
                "key": key,
                "clips": len(scored),
                "wer": round(errors / total_words, 4) if total_words else None,
                "oracle": round(oracle_errors / total_words, 4) if total_words else None,
            }
        )
    return output


def default_selection(result: dict[str, Any]) -> list[str]:
    available = available_models(result)
    for pool_id, pool in ENSEMBLE_POOLS:
        if pool_id != "low-latency":
            continue
        members = [model for model in pool if model in available]
        if len(members) >= 2:
            return members
    return available[:3]


def ensemble_report(
    result: dict[str, Any], *, preset_ids: Iterable[str] = DEFAULT_POOL_IDS
) -> dict[str, Any]:
    available = available_models(result)
    weights = {model: model_weight(model) for model in available}
    presets: list[dict[str, Any]] = []
    for pool_id, pool in ENSEMBLE_POOLS:
        if pool_id not in preset_ids:
            continue
        members = _pool_members(pool, available)
        if pool_id == "english-vosk" and VOSK_MODEL not in available:
            continue
        if pool_id in {"german", "german-realtime"} and COHERE_MODEL not in available:
            continue
        if pool_id != "all" and len(members) < 2:
            continue
        if pool_id == "all":
            members = full_coverage_models(result)
        if not members:
            continue
        selection = simulate_selection(result, members, primary=members[0])
        presets.append(
            {
                "id": pool_id,
                "models": selection["models"],
                "primary": selection["primary"],
                "metrics": selection["metrics"],
            }
        )
    initial = simulate_selection(result, default_selection(result))
    return {
        "generated_at": result.get("generated_at"),
        "available_models": available,
        "weights": weights,
        "presets": presets,
        "selection": initial,
    }
