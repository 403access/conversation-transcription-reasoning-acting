"""Find public-domain films on YouTube that carry uploader-written subtitles.

The fixture pipeline needs two things from a source: a long upload and a manual
English caption track. Auto-generated captions are unusable as a reference
because they were produced by a speech model, so this script reports which
uploads ship manual subtitles and at which languages.

    uv run --project services/core --with yt-dlp python \
        services/core/scripts/discover_asr_fixtures.py \
        --query "Detour 1945 full movie" --query "D.O.A. 1950 full movie"

Then rank scenes with `find_fixture_windows.py` and confirm the captions match
the audio with `screen_asr_fixture.py`.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

DEFAULT_QUERIES = (
    "public domain film noir full movie",
    "public domain classic film full movie",
    "Alfred Hitchcock public domain full movie",
)


def load_yt_dlp():
    try:
        import yt_dlp
    except ModuleNotFoundError as exc:  # pragma: no cover - dependency hint
        raise SystemExit("yt-dlp is not installed. Add `--with yt-dlp` to uv run.") from exc
    return yt_dlp


def inspect(ydl_module, target: str) -> dict | None:
    options = {"quiet": True, "no_warnings": True, "skip_download": True}
    try:
        with ydl_module.YoutubeDL(options) as ydl:
            return ydl.extract_info(target, download=False, process=False)
    except Exception as exc:  # noqa: BLE001 - candidate rejected, keep going
        print(f"  skip {target}: {exc}", file=sys.stderr)
        return None


def search(query: str, limit: int, min_seconds: int, ydl_module) -> list[dict]:
    options = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "extract_flat": True,
    }
    with ydl_module.YoutubeDL(options) as ydl:
        listing = ydl.extract_info(f"ytsearch{limit}:{query}", download=False, process=False)

    rows: list[dict] = []
    for entry in listing.get("entries") or []:
        video_id = entry.get("id")
        duration = entry.get("duration") or 0
        if not video_id or duration < min_seconds:
            continue
        meta = inspect(ydl_module, f"https://www.youtube.com/watch?v={video_id}")
        if meta is None:
            continue
        manual = sorted((meta.get("subtitles") or {}).keys())
        rows.append(
            {
                "id": video_id,
                "duration": duration,
                "title": entry.get("title") or meta.get("title"),
                "channel": entry.get("channel") or meta.get("channel"),
                "manual_subtitles": manual,
                "has_english": "en" in manual,
                "url": f"https://www.youtube.com/watch?v={video_id}",
            }
        )
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--query", action="append", help="search phrase (repeatable)")
    parser.add_argument("--limit", type=int, default=6, help="results per query")
    parser.add_argument(
        "--min-duration-min",
        type=float,
        default=20,
        help="ignore uploads shorter than this many minutes",
    )
    parser.add_argument("--json", type=Path, help="write the rows as JSON")
    args = parser.parse_args(argv)

    queries = args.query or list(DEFAULT_QUERIES)
    ydl_module = load_yt_dlp()
    rows: list[dict] = []
    for query in queries:
        print(f"# {query}")
        found = search(query, args.limit, int(args.min_duration_min * 60), ydl_module)
        for row in found:
            mark = "EN " if row["has_english"] else "   "
            minutes = row["duration"] // 60
            print(f"{mark}{row['id']}  {minutes:3d}m  {(row['title'] or '')[:70]}")
        rows.extend(found)

    english = [row for row in rows if row["has_english"]]
    print(f"\n{len(english)} of {len(rows)} uploads have manual English subtitles")

    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")
        print(f"json: {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
