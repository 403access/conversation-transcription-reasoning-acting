"""Compare faster-whisper backends and word-timestamp cost on one fixture clip.

This reproduces the CPU-vs-MPS numbers used in the native/performance plan:

    uv run --project services/core python services/core/scripts/assess_asr_backend.py
    uv run --project services/core python services/core/scripts/assess_asr_backend.py \
        --model base --start 6 --duration 15 --runs 5
    uv run --project services/core python services/core/scripts/assess_asr_backend.py \
        --devices cpu --word-timestamps off

`device="auto"` in faster-whisper chooses CUDA when present and otherwise CPU; it
does not pick Apple MPS. This script makes the comparison explicit so the MPS
decision is based on this machine, not on a vendor claim.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import wave
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_FIXTURE = ROOT / "services/core/fixtures/asr/clean-interrogation.wav"
COMPUTE_TYPES = {"cpu": "int8", "mps": "float16"}


def _read_clip(path: Path, start_s: float, duration_s: float) -> np.ndarray:
    with wave.open(str(path), "rb") as handle:
        if handle.getnchannels() != 1 or handle.getsampwidth() != 2:
            raise SystemExit("fixture must be mono 16-bit PCM")
        if handle.getframerate() != 16_000:
            raise SystemExit(f"fixture must be 16 kHz, got {handle.getframerate()}")
        sample_start = int(start_s * 16_000)
        sample_end = sample_start + int(duration_s * 16_000)
        handle.setpos(min(sample_start, handle.getnframes()))
        pcm = np.frombuffer(handle.readframes(sample_end - sample_start), dtype=np.int16)
    return pcm.astype(np.float32) / 32768.0


def _transcribe(
    model: Any, audio: np.ndarray, language: str | None, words: bool
) -> tuple[str, float]:
    started = time.perf_counter()
    segments, _ = model.transcribe(
        audio,
        beam_size=1,
        language=language,
        vad_filter=False,
        condition_on_previous_text=False,
        word_timestamps=words,
    )
    text = " ".join(segment.text.strip() for segment in segments).strip()
    return text, time.perf_counter() - started


def _similarity(reference: str, candidate: str) -> float:
    return round(SequenceMatcher(None, reference, candidate).ratio(), 4)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fixture", type=Path, default=DEFAULT_FIXTURE)
    parser.add_argument("--model", default="base")
    parser.add_argument("--start", type=float, default=6.0, help="clip start in seconds")
    parser.add_argument("--duration", type=float, default=15.0, help="clip length in seconds")
    parser.add_argument("--runs", type=int, default=3, help="timed runs after one warm-up")
    parser.add_argument("--language", default="en")
    parser.add_argument("--devices", default="cpu,mps")
    parser.add_argument(
        "--word-timestamps",
        choices=("both", "on", "off"),
        default="both",
        help="measure precise word timings, estimated timings, or both",
    )
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    try:
        from faster_whisper import WhisperModel
    except ImportError:
        raise SystemExit("faster-whisper is not installed; run `make models` first") from None

    audio = _read_clip(args.fixture, args.start, args.duration)
    audio_s = len(audio) / 16_000
    words_options = {"both": (False, True), "on": (True,), "off": (False,)}[args.word_timestamps]
    rows: list[dict[str, Any]] = []

    for device in [item.strip() for item in args.devices.split(",") if item.strip()]:
        compute = COMPUTE_TYPES.get(device)
        if compute is None:
            print(f"skip unknown device {device!r}", file=sys.stderr)
            continue
        try:
            load_started = time.perf_counter()
            model = WhisperModel(args.model, device=device, compute_type=compute)
            load_s = time.perf_counter() - load_started
        except Exception as exc:  # noqa: BLE001 - MPS may be unavailable
            print(f"{device}: cannot load {args.model}: {exc}", file=sys.stderr)
            continue
        for words in words_options:
            try:
                _transcribe(model, audio, args.language, words)  # warm-up
                times: list[float] = []
                text = ""
                for _ in range(max(1, args.runs)):
                    text, elapsed = _transcribe(model, audio, args.language, words)
                    times.append(elapsed)
            except Exception as exc:  # noqa: BLE001 - report and continue
                print(f"{device} words={words}: failed: {exc}", file=sys.stderr)
                continue
            best = min(times)
            rows.append(
                {
                    "device": device,
                    "compute_type": compute,
                    "word_timestamps": words,
                    "model": args.model,
                    "clip_s": round(audio_s, 2),
                    "load_s": round(load_s, 3),
                    "median_s": round(sorted(times)[len(times) // 2], 3),
                    "best_s": round(best, 3),
                    "realtime_factor": round(audio_s / best, 1) if best else None,
                    "chars": len(text),
                    "text": text,
                }
            )
            load_s = 0.0  # only report the real model load once
        del model

    baseline = next(
        (row["text"] for row in rows if row["device"] == "cpu" and not row["word_timestamps"]),
        rows[0]["text"] if rows else "",
    )
    for row in rows:
        row["text_similarity_to_cpu_plain"] = _similarity(baseline, row["text"])

    if args.json:
        print(json.dumps({"fixture": str(args.fixture), "rows": rows}, indent=2))
    else:
        print(
            f"model={args.model} fixture={args.fixture.name} clip={audio_s:.1f}s runs={args.runs}"
        )
        print(
            f"{'device':>7} {'compute':>8} {'words':>5} {'load s':>7} "
            f"{'median s':>9} {'best s':>7} {'RTF':>6} {'sim':>6} chars"
        )
        for row in rows:
            print(
                f"{row['device']:>7} {row['compute_type']:>8} "
                f"{str(row['word_timestamps']):>5} {row['load_s']:>7.2f} "
                f"{row['median_s']:>9.2f} {row['best_s']:>7.2f} "
                f"{str(row['realtime_factor']):>6} "
                f"{row['text_similarity_to_cpu_plain']:>6.3f} {row['chars']}"
            )
        print(
            "RTF = audio seconds / best wall second; higher is faster. "
            "sim compares text to CPU plain."
        )
        print(
            "MPS is experimental in CTranslate2; validate WER on the fixture set "
            "before defaulting to it."
        )
    return 0 if rows else 1


if __name__ == "__main__":
    raise SystemExit(main())
