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
from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ctra.asr.apple_speech import default_binary as apple_binary
from ctra.asr.catalog import (
    APPLE_SPEECH_ENGINE,
    APPLE_SPEECH_MODEL,
    COHERE_ENGINE,
    COHERE_MODEL,
    SHERPA_ENGINE,
    SHERPA_MODEL,
    VOSK_ENGINE,
    VOSK_MODEL,
    WHISPER_ENGINE,
    cohere_model_available,
    default_model_dir,
    model_available,
)
from ctra.asr_eval import (
    FIXTURES_DIR,
    FixtureError,
    check_budgets,
    format_detail,
    format_table,
    iter_evaluate,
    load_manifest,
    results_path,
    save_result,
    save_status,
    status_path,
    summarise,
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
    vosk_dir = settings.vosk_dir
    if module_available("vosk") and vosk_dir.is_dir():
        available.append(VOSK_ENGINE)
    cohere_dir = settings.cohere_dir
    if module_available("sherpa_onnx") and cohere_model_available(cohere_dir):
        available.append(COHERE_ENGINE)
    if not available:
        raise SystemExit(
            "no local ASR engine is installed; run `make models` or `make models-sherpa` first"
        )
    if SHERPA_MODEL in models and SHERPA_ENGINE not in available:
        raise SystemExit(f"{SHERPA_MODEL} is not installed; run `make models-sherpa` first")
    if APPLE_SPEECH_MODEL in models and APPLE_SPEECH_ENGINE not in available:
        raise SystemExit(f"{APPLE_SPEECH_MODEL} needs the native helper; run `make native-build`")
    if VOSK_MODEL in models and VOSK_ENGINE not in available:
        raise SystemExit(
            f"{VOSK_MODEL} is not installed; run `uv sync --extra stt-vosk` and `make models-vosk`"
        )
    if COHERE_MODEL in models and COHERE_ENGINE not in available:
        raise SystemExit(f"{COHERE_MODEL} is not installed; run `make models-cohere`")
    return EngineStatus(
        asr_engine=WHISPER_ENGINE,
        asr_model=models[0],
        llm_engine="mock",
        llm_model="mock-reasoner-1",
        asr_available=tuple(available),
        asr_model_dir=model_dir,
        asr_num_threads=settings.asr_num_threads,
        asr_apple_bin=apple_bin,
        asr_vosk_dir=vosk_dir,
        asr_cohere_dir=cohere_dir,
    )


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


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
    parser.add_argument("--language", help="restrict fixtures to one base language code (e.g. de)")
    parser.add_argument("--vad-threshold", type=float, default=0.012)
    parser.add_argument("--silence-ms", type=int, default=650)
    parser.add_argument("--max-utterance-ms", type=int, default=15_000)
    parser.add_argument("--json", type=Path, help="write an extra copy of the result")
    parser.add_argument(
        "--no-save",
        action="store_true",
        help="do not update the dashboard's stored result or live status",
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
    if args.language:
        wanted_language = args.language.strip().lower().split("-", 1)[0]
        fixtures = [
            fixture
            for fixture in fixtures
            if (fixture.language or "").split("-", 1)[0].lower() == wanted_language
        ]
        if not fixtures:
            print(f"no fixtures matched language {args.language}", file=sys.stderr)
            return 2

    settings = load_settings()
    engines = build_engines(args.models)
    model_list = list(args.models)
    fixture_by_id = {fixture.id: fixture for fixture in fixtures}
    total_duration = round(sum(fixture.duration_s or 0 for fixture in fixtures), 1)
    stored = results_path(settings.data_dir)
    status_file = status_path(settings.data_dir)
    write_status = not args.no_save

    rows: list[dict[str, Any]] = []
    completed: list[str] = []
    progress: dict[str, dict[str, Any]] = {}
    result: dict[str, Any] | None = None

    def publish(
        *,
        running: bool,
        current: str | None,
        queued: list[str],
        partial_rows: list[dict[str, Any]] | None = None,
    ) -> None:
        if not write_status:
            return
        save_status(
            status_file,
            {
                "running": running,
                "models": model_list,
                "completed": list(completed),
                "current": current,
                "queued": list(queued),
                "progress": progress,
                "rows": partial_rows or [],
                "updated_at": _now(),
            },
        )

    async def evaluate_model(
        model: str,
        queued: list[str],
        model_rows: list[dict[str, Any]],
    ) -> dict[str, Any]:
        model_result: dict[str, Any] | None = None
        processed_duration = 0.0
        async for event in iter_evaluate(
            fixtures,
            models=[model],
            engines=replace(engines, asr_model=model),
            vad_threshold=args.vad_threshold,
            silence_ms=args.silence_ms,
            max_utterance_ms=args.max_utterance_ms,
        ):
            if event["type"] == "fixture":
                model_rows.extend(event["rows"])
                fixture = fixture_by_id.get(event["fixture"])
                if fixture is not None:
                    processed_duration += fixture.duration_s or 0
                progress[model] = {
                    "done": event["index"],
                    "total": event["total"],
                    "duration_s": round(processed_duration, 1),
                    "total_duration_s": total_duration,
                }
                publish(
                    running=True,
                    current=model,
                    queued=queued,
                    partial_rows=model_rows,
                )
            elif event["type"] == "done":
                model_result = event["result"]
        if model_result is None:
            raise FixtureError(f"evaluation for '{model}' produced no result")
        return model_result

    try:
        for index, model in enumerate(model_list):
            queued = model_list[index + 1 :]
            progress[model] = {
                "done": 0,
                "total": len(fixtures),
                "duration_s": 0.0,
                "total_duration_s": total_duration,
            }
            publish(running=True, current=model, queued=queued)
            model_rows: list[dict[str, Any]] = []
            model_result = asyncio.run(evaluate_model(model, queued, model_rows))
            rows.extend(model_result["rows"])
            completed.append(model)
            progress[model] = {
                "done": len(model_result["fixtures"]),
                "total": len(model_result["fixtures"]),
                "duration_s": total_duration,
                "total_duration_s": total_duration,
            }
            result = {
                "generated_at": model_result["generated_at"],
                "host": model_result["host"],
                "fixtures": model_result["fixtures"],
                "models": list(completed),
                "rows": list(rows),
                "summary": summarise(rows, completed),
            }
            if not args.no_save:
                save_result(stored, result)
            next_model = queued[0] if queued else None
            publish(
                running=bool(queued),
                current=next_model,
                queued=queued[1:] if queued else [],
            )
    except BaseException:
        publish(running=False, current=None, queued=[])
        raise

    if result is None:
        print("no models were evaluated", file=sys.stderr)
        return 2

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
        print(f"saved: {stored}")

    problems = check_budgets(result["summary"], max_wer=args.max_wer, max_p95_ms=args.max_p95_ms)
    for problem in problems:
        print(f"BUDGET: {problem}", file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
