"""Run the TRA-3 accuracy harness over the committed ASR fixtures.

    make eval-asr
    uv run --project services/core python services/core/scripts/eval_asr.py \
        --models base small --detail

Exits non-zero when a budget is breached, so CI can gate on accuracy and
latency once the numbers are stable.
"""

from __future__ import annotations

import argparse
import asyncio
import importlib.util
import json
import sys
from pathlib import Path

from ctra.asr.apple_speech import default_binary as apple_binary
from ctra.asr.catalog import (
    APPLE_SPEECH_ENGINE,
    APPLE_SPEECH_MODEL,
    SHERPA_ENGINE,
    SHERPA_MODEL,
    WHISPER_ENGINE,
    default_model_dir,
    model_available,
)
from ctra.asr_eval import (
    FIXTURES_DIR,
    FixtureError,
    check_budgets,
    evaluate,
    format_detail,
    format_table,
    load_manifest,
    results_path,
    save_result,
)
from ctra.config import load_settings
from ctra.engines import EngineStatus

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_MODELS = ("base", "small")


def module_available(name: str) -> bool:
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ValueError):
        return False


def build_engines(models: list[str]) -> EngineStatus:
    settings = load_settings()
    model_dir = settings.sherpa_dir or default_model_dir(settings.data_dir)
    available: list[str] = []
    if module_available("faster_whisper"):
        available.append(WHISPER_ENGINE)
    if module_available("sherpa_onnx") and model_available(model_dir):
        available.append(SHERPA_ENGINE)
    apple_bin = settings.apple_asr_bin or apple_binary()
    if apple_bin is not None:
        available.append(APPLE_SPEECH_ENGINE)
    if not available:
        raise SystemExit(
            "no local ASR engine is installed; run `make models` or `make models-sherpa` first"
        )
    if SHERPA_MODEL in models and SHERPA_ENGINE not in available:
        raise SystemExit(f"{SHERPA_MODEL} is not installed; run `make models-sherpa` first")
    if APPLE_SPEECH_MODEL in models and APPLE_SPEECH_ENGINE not in available:
        raise SystemExit(
            f"{APPLE_SPEECH_MODEL} needs the native helper; run `make native-build`"
        )
    return EngineStatus(
        asr_engine=WHISPER_ENGINE,
        asr_model=models[0],
        llm_engine="mock",
        llm_model="mock-reasoner-1",
        asr_available=tuple(available),
        asr_model_dir=model_dir,
        asr_num_threads=settings.asr_num_threads,
        asr_apple_bin=apple_bin,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--fixtures",
        type=Path,
        default=FIXTURES_DIR / "manifest.json",
        help="manifest path or fixture directory",
    )
    parser.add_argument(
        "--models",
        nargs="+",
        default=list(DEFAULT_MODELS),
        help=f"model ids to compare (default: {' '.join(DEFAULT_MODELS)})",
    )
    parser.add_argument("--only", action="append", help="fixture id (repeatable)")
    parser.add_argument("--vad-threshold", type=float, default=0.012)
    parser.add_argument("--silence-ms", type=int, default=650)
    parser.add_argument("--max-utterance-ms", type=int, default=15_000)
    parser.add_argument("--json", type=Path, help="write an extra copy of the result")
    parser.add_argument(
        "--no-save",
        action="store_true",
        help="do not update the dashboard's stored result",
    )
    parser.add_argument("--detail", action="store_true", help="print one row per fixture")
    parser.add_argument("--max-wer", type=float, help="fail above this WER (0-1)")
    parser.add_argument("--max-p95-ms", type=float, help="fail above this p95 latency")
    args = parser.parse_args(argv)

    manifest = args.fixtures / "manifest.json" if args.fixtures.is_dir() else args.fixtures
    try:
        fixtures = load_manifest(manifest)
    except FixtureError as exc:
        print(exc, file=sys.stderr)
        return 2
    if args.only:
        wanted = set(args.only)
        fixtures = [fixture for fixture in fixtures if fixture.id in wanted]
        if not fixtures:
            print(f"no fixtures matched {args.only}", file=sys.stderr)
            return 2

    engines = build_engines(args.models)
    result = asyncio.run(
        evaluate(
            fixtures,
            models=args.models,
            engines=engines,
            vad_threshold=args.vad_threshold,
            silence_ms=args.silence_ms,
            max_utterance_ms=args.max_utterance_ms,
        )
    )

    print(
        f"fixtures: {', '.join(f['id'] for f in result['fixtures'])} "
        f"({len(result['fixtures'])} x {result['fixtures'][0]['duration_s']}s)"
    )
    print(format_table(result["summary"]))
    if args.detail:
        print()
        print(format_detail(result["rows"]))

    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        print(f"\njson: {args.json}")
    if not args.no_save:
        stored = results_path(load_settings().data_dir)
        save_result(stored, result)
        print(f"saved: {stored}")

    problems = check_budgets(result["summary"], max_wer=args.max_wer, max_p95_ms=args.max_p95_ms)
    for problem in problems:
        print(f"BUDGET: {problem}", file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
