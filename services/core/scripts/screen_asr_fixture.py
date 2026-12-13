"""Score one candidate window against its uploader subtitles before adding it.

YouTube captions are not always what the actors say: AI re-dubs paraphrase the
dialogue, and some uploads ship translated subtitle packs. Both produce a
reference transcript that no speech model could match, which shows up as a WER
far above a normal recognition error. This script is the gate: it slices the
window, normalises the level, runs a reference model and prints WER plus the
reference and hypothesis side by side.

    uv run --project services/core --with yt-dlp --with av python \
        services/core/scripts/screen_asr_fixture.py \
        --url https://www.youtube.com/watch?v=-6lNFsLTVZk \
        --start 2125.6 --end 2170.1 --model small

Exit code is 1 when WER exceeds `--max-wer` (default 0.25), so the check can
run in a loop over candidates.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import tempfile
from pathlib import Path

from fetch_asr_fixtures import DEFAULT_CACHE, download, slice_pcm

from ctra.asr_eval import (
    Fixture,
    evaluate,
    normalise_pcm,
    parse_vtt,
    reference_from_cues,
    write_wav,
)
from ctra.engines import WHISPER_ENGINE, EngineStatus


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True, help="YouTube watch URL")
    parser.add_argument("--start", type=float, required=True, help="window start (s)")
    parser.add_argument("--end", type=float, required=True, help="window end (s)")
    parser.add_argument("--model", default="small", help="reference model id")
    parser.add_argument("--vad-threshold", type=float, default=0.012)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    parser.add_argument(
        "--max-wer",
        type=float,
        default=0.25,
        help="fail above this WER; captions are probably not verbatim",
    )
    parser.add_argument("--json", type=Path)
    args = parser.parse_args(argv)

    audio, subtitles = download(args.url, args.cache, force=False)
    cues = parse_vtt(subtitles)
    reference = reference_from_cues(cues, args.start, args.end)
    if not reference:
        print("no subtitles inside the window", file=sys.stderr)
        return 2

    with tempfile.TemporaryDirectory(prefix="ctra-screen-") as scratch:
        wav = Path(scratch) / "candidate.wav"
        write_wav(wav, normalise_pcm(slice_pcm(audio, args.start, args.end)))
        text = Path(scratch) / "reference.txt"
        text.write_text(reference + "\n", encoding="utf-8")
        fixture = Fixture(
            id="candidate",
            profile="clean",
            language="en",
            audio=wav,
            reference_file=text,
        )
        engines = EngineStatus(
            asr_engine=WHISPER_ENGINE,
            asr_model=args.model,
            llm_engine="mock",
            llm_model="mock-reasoner-1",
            asr_available=(WHISPER_ENGINE,),
        )
        result = asyncio.run(
            evaluate(
                [fixture],
                models=[args.model],
                engines=engines,
                vad_threshold=args.vad_threshold,
            )
        )
        row = result["rows"][0]
        wer = row["wer"]

    print(f"model      {args.model}")
    print(f"window     {args.start:.1f} -> {args.end:.1f} ({args.end - args.start:.1f}s)")
    print(f"segments   {row['segments']}   p95 {row['p95_ms']:.0f} ms")
    print(f"WER        {'-' if wer is None else f'{wer * 100:.1f}%'}")
    print(f"\nREF  {row['reference']}\n\nHYP  {row['transcript']}")

    if wer is not None and wer > args.max_wer:
        print(
            f"\nWARN {wer * 100:.1f}% is above {args.max_wer * 100:.0f}%: "
            "the captions may be rewritten, translated or simply hard.",
            file=sys.stderr,
        )

    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(row, indent=2) + "\n", encoding="utf-8")
        print(f"json: {args.json}")

    return 1 if wer is not None and wer > args.max_wer else 0


if __name__ == "__main__":
    raise SystemExit(main())
