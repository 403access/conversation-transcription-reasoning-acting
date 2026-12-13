"""Rank dialogue-dense windows inside a subtitle track.

Given a WebVTT file (or a YouTube URL, whose English subtitles are fetched
first) this prints the windows with the most spoken words per fixed length.
Those windows are the candidates for a TRA-3 fixture; `screen_asr_fixture.py`
then checks that the captions really match the audio.

    uv run --project services/core --with yt-dlp python \
        services/core/scripts/find_fixture_windows.py \
        --url https://www.youtube.com/watch?v=rteEkq6qz1w --length 45
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from ctra.asr_eval import parse_vtt, words

DEFAULT_CACHE = Path("data/fixtures/cache")


def download_subtitles(url: str, cache: Path) -> Path:
    try:
        import yt_dlp
    except ModuleNotFoundError as exc:  # pragma: no cover - dependency hint
        raise SystemExit("yt-dlp is not installed. Add `--with yt-dlp` to uv run.") from exc

    cache.mkdir(parents=True, exist_ok=True)
    options = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "writesubtitles": True,
        "writeautomaticsub": False,
        "subtitleslangs": ["en"],
        "subtitlesformat": "vtt",
        "outtmpl": str(cache / "%(id)s"),
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(url, download=False)
        video_id = info.get("id")
        ydl.download([url])

    path = cache / f"{video_id}.en.vtt"
    if not path.is_file():
        raise SystemExit(f"no uploader English subtitle track for {url}")
    return path


def windows(cues, length: float) -> list[dict]:
    rows: list[dict] = []
    for index, cue in enumerate(cues):
        end = cue.start + length
        selected = [item for item in cues[index:] if item.end <= end]
        if not selected:
            continue
        word_count = sum(len(words(item.text)) for item in selected)
        rows.append(
            {
                "start": round(cue.start, 1),
                "end": round(selected[-1].end, 1),
                "seconds": round(selected[-1].end - cue.start, 1),
                "words": word_count,
                "cues": len(selected),
                "words_per_second": round(word_count / max(0.1, selected[-1].end - cue.start), 2),
            }
        )
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--vtt", type=Path, help="local WebVTT file")
    source.add_argument("--url", help="YouTube URL to fetch subtitles from")
    parser.add_argument("--length", type=float, default=45.0, help="window seconds")
    parser.add_argument("--top", type=int, default=5)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--json", type=Path)
    args = parser.parse_args(argv)

    vtt = args.vtt or download_subtitles(args.url, args.cache)

    cues = parse_vtt(vtt)
    if not cues:
        raise SystemExit(f"{vtt} has no usable cues")

    ranked = sorted(windows(cues, args.length), key=lambda row: row["words"], reverse=True)
    print(f"{'start':>8} {'end':>8} {'secs':>5} {'words':>5} {'w/s':>5}  cues")
    for row in ranked[: args.top]:
        print(
            f"{row['start']:>8.1f} {row['end']:>8.1f} {row['seconds']:>5.1f} "
            f"{row['words']:>5} {row['words_per_second']:>5.2f}  {row['cues']}"
        )

    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(ranked, indent=2) + "\n", encoding="utf-8")
        print(f"json: {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
