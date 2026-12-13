"""Print CTRA's audio, memory and disk budgets from first principles.

This is the arithmetic behind the capacity tables in
``RESOURCE_USAGE_AND_CAPACITY.md``. It does not start a model; it turns the
constants the runtime actually uses into per-hour, per-session and
per-machine numbers.

    uv run --project services/core python services/core/scripts/assess_capacity.py
    uv run --project services/core python services/core/scripts/assess_capacity.py \
        --sessions 3 --hours 8 --asr-model base --llm-model llama3.2:3b --num-ctx 4096
    uv run --project services/core python services/core/scripts/assess_capacity.py --json
"""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path
from typing import Any

from ctra.asr.catalog import SHERPA_ENGINE, SHERPA_MODEL
from ctra.resources import (
    DISK_SAFETY_BYTES,
    RUNTIME_OVERHEAD_BYTES,
    asr_footprint,
    llm_footprint,
)

SAMPLE_RATE = 16_000
BYTES_PER_SAMPLE = 2  # mono int16
TTS_RATE = 22_050
TTS_BYTES_PER_SAMPLE = 2
BASE64_OVERHEAD = 4 / 3


def _mb(value: float) -> float:
    return round(value / 1024**2, 1)


def _gb(value: float) -> float:
    return round(value / 1024**3, 2)


def _engine_for_model(model: str) -> str:
    return SHERPA_ENGINE if model == SHERPA_MODEL else "faster-whisper"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sessions", type=int, default=1)
    parser.add_argument("--hours", type=float, default=8.0, help="recording length per session")
    parser.add_argument("--asr-model", default="base")
    parser.add_argument("--llm-model", default="llama3.2:3b")
    parser.add_argument("--num-ctx", type=int, default=4096)
    parser.add_argument("--reasoning", action=argparse.BooleanOptionalAction, default=True)
    parser.add_argument("--tts-max-chars", type=int, default=600)
    parser.add_argument("--chars-per-second", type=float, default=14.0)
    parser.add_argument("--queue-depth", type=int, default=32)
    parser.add_argument("--max-utterance-s", type=float, default=15.0)
    parser.add_argument("--data-dir", type=Path, default=Path("./data"))
    parser.add_argument("--reserve-gb", type=float, default=1.0, help="disk kept free")
    parser.add_argument("--os-reserve-gb", type=float, default=4.0, help="OS/apps memory reserve")
    parser.add_argument("--browser-mb", type=float, default=500.0, help="one dashboard tab")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    audio_bps = SAMPLE_RATE * BYTES_PER_SAMPLE
    audio_per_hour = audio_bps * 3600
    queue_per_session = args.queue_depth * args.max_utterance_s * audio_bps
    tts_seconds = args.tts_max_chars / args.chars_per_second
    tts_wav = TTS_RATE * TTS_BYTES_PER_SAMPLE * tts_seconds
    tts_base64 = tts_wav * BASE64_OVERHEAD

    engine = _engine_for_model(args.asr_model)
    asr = asr_footprint(engine, args.asr_model)
    llm = llm_footprint(args.llm_model)
    kv_bytes = int(llm.kv_bytes_per_1k * args.num_ctx / 1000) if args.reasoning else 0
    # Ollama holds one copy of the weights and KV cache for all sessions; the
    # core and one shared LLM are fixed, while ASR workspace is modelled per
    # session (conservative: Whisper shares weight pages in practice).
    shared_ram = RUNTIME_OVERHEAD_BYTES + (llm.weights_bytes + kv_bytes if args.reasoning else 0)
    per_session_ram = asr.ram_bytes
    total_ram = shared_ram + per_session_ram * args.sessions
    machine_ram = total_ram + args.os_reserve_gb * 1024**3 + args.browser_mb * 1024**2

    try:
        usage = shutil.disk_usage(args.data_dir)
        disk_free = usage.free
    except OSError:
        disk_free = 0
    recording_total = audio_per_hour * args.hours * args.sessions
    usable_disk = max(0, disk_free - DISK_SAFETY_BYTES - args.reserve_gb * 1024**3)
    hours_until_full = (
        usable_disk / (audio_per_hour * max(1, args.sessions)) if audio_per_hour else 0
    )

    result: dict[str, Any] = {
        "inputs": {
            "sessions": args.sessions,
            "hours": args.hours,
            "asr_model": args.asr_model,
            "llm_model": args.llm_model,
            "num_ctx": args.num_ctx,
            "reasoning": args.reasoning,
        },
        "audio": {
            "bytes_per_second": audio_bps,
            "mb_per_minute": _mb(audio_bps * 60),
            "mb_per_hour": _mb(audio_per_hour),
            "gb_per_day": _gb(audio_per_hour * 24),
            "gb_for_all_sessions": _gb(recording_total),
            "queue_bytes_per_session": int(queue_per_session),
            "queue_mb_per_session": _mb(queue_per_session),
            "queue_mb_all_sessions": _mb(queue_per_session * args.sessions),
        },
        "tts": {
            "seconds": round(tts_seconds, 1),
            "wav_mb": _mb(tts_wav),
            "base64_mb": _mb(tts_base64),
        },
        "models": {
            "asr_disk_mb": _mb(asr.disk_bytes),
            "asr_ram_per_session_mb": _mb(asr.ram_bytes),
            "llm_disk_gb": _gb(llm.disk_bytes),
            "llm_weights_gb": _gb(llm.weights_bytes),
            "llm_kv_mb": _mb(kv_bytes),
            "runtime_overhead_mb": _mb(RUNTIME_OVERHEAD_BYTES),
            "shared_ram_gb": _gb(shared_ram),
            "per_session_ram_mb": _mb(per_session_ram),
            "estimated_ram_total_gb": _gb(total_ram),
            "estimated_ram_machine_gb": _gb(machine_ram),
            "os_reserve_gb": args.os_reserve_gb,
            "browser_mb": args.browser_mb,
        },
        "disk": {
            "free_gb": _gb(disk_free),
            "reserve_gb": args.reserve_gb,
            "usable_gb": _gb(usable_disk),
            "hours_until_full": round(hours_until_full, 1),
            "model_download_gb": _gb(asr.disk_bytes + (llm.disk_bytes if args.reasoning else 0)),
        },
    }

    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print(
            f"input: {args.sessions} session(s), {args.hours:g} h each, "
            f"ASR={args.asr_model}, LLM={args.llm_model if args.reasoning else 'off'} "
            f"@ {args.num_ctx} ctx"
        )
        print("\nAudio (16 kHz mono int16, recorded before segmentation)")
        print(
            f"  {result['audio']['mb_per_hour']:>9.1f} MiB/h/session   "
            f"{result['audio']['gb_per_day']:>7.2f} GiB/day/session"
        )
        print(
            f"  {result['audio']['gb_for_all_sessions']:>7.2f} GiB for "
            f"{args.sessions} x {args.hours:g} h"
        )
        print(
            f"  backlog queue max {result['audio']['queue_mb_per_session']:.1f} MiB/session "
            f"({result['audio']['queue_mb_all_sessions']:.1f} MiB for {args.sessions})"
        )
        print("\nVoice output")
        print(f"  {tts_seconds:.1f} s WAV for {args.tts_max_chars} chars")
        print(
            f"  {result['tts']['wav_mb']:.2f} MiB raw, "
            f"{result['tts']['base64_mb']:.2f} MiB as one base64 WebSocket event"
        )
        print("\nEstimated resident memory (planning numbers)")
        print(
            f"  shared: runtime {result['models']['runtime_overhead_mb']:.0f} MiB + "
            f"LLM {result['models']['llm_weights_gb']:.2f} GiB weights + "
            f"{result['models']['llm_kv_mb']:.0f} MiB KV "
            f"= {result['models']['shared_ram_gb']:.2f} GiB"
        )
        print(
            f"  per session: ASR {result['models']['per_session_ram_mb']:.0f} MiB "
            f"x {args.sessions} = {_gb(per_session_ram * args.sessions):.2f} GiB"
        )
        print(
            f"  CTRA total {result['models']['estimated_ram_total_gb']:.2f} GiB; "
            f"with OS reserve {args.os_reserve_gb:g} GiB and one browser tab "
            f"{args.browser_mb:.0f} MiB = {result['models']['estimated_ram_machine_gb']:.2f} GiB"
        )
        print("\nDisk")
        print(
            f"  free {result['disk']['free_gb']:.2f} GiB, keep {args.reserve_gb:g} GiB free -> "
            f"{result['disk']['hours_until_full']:.1f} h of recording at this rate"
        )
        print(f"  model download budget {result['disk']['model_download_gb']:.2f} GiB")
        print("\nModel RAM is a conservative plan. Measured multi-session RSS can be lower when")
        print("the same weights are shared by the OS, and higher for ONNX models that copy them.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
