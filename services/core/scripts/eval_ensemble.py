"""Offline ROVER simulation over already stored ASR transcripts.

Reads ``data/evals/asr.json`` (or ``--results``), fuses candidate pools using
``ctra.asr.fusion`` and reports weighted WER plus per-slice breakdowns.
No audio or models are loaded.
"""

from __future__ import annotations

import argparse
import json
from collections import defaultdict
from pathlib import Path

from ctra.asr.fusion import FusionCandidate, fuse_candidates, model_weight
from ctra.benchmark import word_error_rate, words

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_RESULTS = ROOT / "data" / "evals" / "asr.json"

POOLS = {
    "quality": ["large-v3", "large-v3-turbo", "parakeet-tdt-0.6b-v3"],
    "balanced": ["medium", "parakeet-tdt-0.6b-v3", "apple-speech"],
    "low-latency": ["small", "parakeet-tdt-0.6b-v3", "apple-speech"],
    "all": [],
}


def score(rows, fixture_meta, models: list[str], primary: str, *, oracle: bool = False):
    errors = 0
    total_words = 0
    slices: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0])
    imports = 0
    for fixture, by_model in rows.items():
        meta = fixture_meta.get(fixture, {})
        selected = [by_model[m] for m in models if m in by_model and by_model[m]["wer"] is not None]
        if not selected:
            continue
        reference = selected[0]["reference"]

        def add(wer: float | None) -> None:
            nonlocal errors, total_words, imports
            if wer is None:
                return
            n = len(words(reference))
            errors += wer * n
            total_words += n
            for key in (
                (meta.get("language") or "auto").split("-")[0],
                meta.get("profile") or by_model[selected[0]["model"]]["profile"],
                str((meta.get("content") or {}).get("speakers") or ""),
            ):
                slices[key][0] += wer * n
                slices[key][1] += n

        if oracle:
            best = min(selected, key=lambda row: row["wer"])
            add(best["wer"])
        else:
            fused = fuse_candidates(
                [
                    FusionCandidate(
                        model=row["model"],
                        text=row["transcript"] or "",
                        weight=model_weight(row["model"]),
                    )
                    for row in selected
                ],
                primary_model=primary,
            )
            add(word_error_rate(reference, fused.text))
        imports += 1
    return errors / total_words if total_words else None, imports


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", type=Path, default=DEFAULT_RESULTS)
    parser.add_argument("--json", type=Path)
    args = parser.parse_args(argv)
    data = json.loads(args.results.read_text(encoding="utf-8"))
    fixture_meta = {item["id"]: item for item in data.get("fixtures", [])}
    rows: dict[str, dict[str, dict]] = defaultdict(dict)
    for row in data["rows"]:
        rows[row["fixture"]][row["model"]] = row
    models = data["models"]
    available_pools = {}
    for name, pool in POOLS.items():
        members = pool or models
        available_pools[name] = [m for m in members if m in models]
    report = {"single": {}, "oracle": {}, "rover": {}, "pools": available_pools}
    print(f"{'model/pool':<32} {'WER':>7} {'oracle':>8} {'clips':>6}")
    print("-" * 58)
    for model in models:
        single = score(rows, fixture_meta, [model], model)
        report["single"][model] = single[0]
        print(f"{model:<32} {single[0] * 100:6.2f}% {'':>8} {single[1]:6d}")
    for name, pool in available_pools.items():
        if not pool:
            continue
        rover = score(rows, fixture_meta, pool, pool[0])
        oracle = score(rows, fixture_meta, pool, pool[0], oracle=True)
        report["rover"][name] = rover[0]
        report["oracle"][name] = oracle[0]
        print(f"{name:<32} {rover[0] * 100:6.2f}% {oracle[0] * 100:7.2f}% {rover[1]:6d}")
    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
