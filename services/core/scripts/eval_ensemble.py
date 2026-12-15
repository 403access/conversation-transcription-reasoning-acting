"""Offline ROVER simulation over already stored ASR transcripts.

Reads ``data/evals/asr.json`` (or ``--results``), fuses candidate pools using
``ctra.asr.fusion`` and reports weighted WER plus per-clip oracle bounds.
No audio or models are loaded.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from ctra.asr.catalog import VOSK_MODEL
from ctra.asr.ensemble_eval import (
    ENSEMBLE_POOLS,
    available_models,
    full_coverage_models,
    simulate_selection,
)

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_RESULTS = ROOT / "data" / "evals" / "asr.json"


def _single_metrics(result: dict[str, Any], model: str) -> tuple[float | None, int]:
    for row in result.get("summary") or []:
        if row.get("model") == model:
            return row.get("wer"), int(row.get("fixtures") or 0)
    selection = simulate_selection(result, [model])
    metrics = selection["metrics"]
    return metrics.get("wer"), int(metrics.get("clips") or 0)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", type=Path, default=DEFAULT_RESULTS)
    parser.add_argument("--json", type=Path)
    args = parser.parse_args(argv)
    result = json.loads(args.results.read_text(encoding="utf-8"))
    models = available_models(result)
    report: dict[str, Any] = {
        "generated_at": result.get("generated_at"),
        "single": {},
        "pools": {},
        "clips": len(result.get("fixtures") or []),
    }
    print(f"{'model/pool':<32} {'WER':>7} {'single':>8} {'oracle':>8} {'clips':>6}")
    print("-" * 66)
    for model in models:
        wer, clips = _single_metrics(result, model)
        report["single"][model] = wer
        print(f"{model:<32} {(wer or 0) * 100:6.2f}% {'':>8} {'':>8} {clips:6d}")
    for name, pool in ENSEMBLE_POOLS:
        members = (
            full_coverage_models(result)
            if not pool
            else [model for model in pool if model in models]
        )
        if name == "english-vosk" and VOSK_MODEL not in members:
            continue
        if not members or (name != "all" and len(members) < 2):
            continue
        selection = simulate_selection(result, members, primary=members[0])
        metrics = selection["metrics"]
        report["pools"][name] = {
            "models": selection["models"],
            "primary": selection["primary"],
            "wer": metrics["rover"],
            "best_single": metrics["best_single"],
            "best_single_model": metrics["best_single_model"],
            "oracle": metrics["oracle"],
            "gain": metrics["gain"],
            "clips": metrics["clips"],
        }
        print(
            f"{name:<32} {metrics['rover'] * 100:6.2f}% "
            f"{metrics['best_single'] * 100:7.2f}% {metrics['oracle'] * 100:7.2f}% "
            f"{metrics['clips']:6d}"
        )
    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
