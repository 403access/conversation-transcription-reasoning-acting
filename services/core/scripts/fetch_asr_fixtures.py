"""Fetch the TRA-3 ASR fixtures from public-domain films on YouTube.

The manifest in `services/core/fixtures/asr/manifest.json` pins a scene window
per fixture. This script downloads the source audio into `data/fixtures/cache`,
slices the window, resamples to the canonical 16 kHz mono PCM and writes the
WAV plus the reference transcript taken from the uploader's subtitle track.

Requires `yt-dlp` and `av`, which stay out of the runtime dependencies:

    make fixtures-asr
    # or
    uv run --project services/core --with yt-dlp --with av \
        python services/core/scripts/fetch_asr_fixtures.py

Sources are public-domain films; check the licence note on each manifest entry
before adding another one.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np

from ctra.asr_eval import (
    SAMPLE_RATE,
    Fixture,
    FixtureError,
    load_manifest,
    normalise_pcm,
    parse_vtt,
    reference_from_cues,
    write_wav,
)

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_MANIFEST = ROOT / "services" / "core" / "fixtures" / "asr" / "manifest.json"
DEFAULT_CACHE = ROOT / "data" / "fixtures" / "cache"


def video_id(url: str) -> str:
    tail = url.rsplit("=", 1)[-1] if "=" in url else url.rsplit("/", 1)[-1]
    if not tail:
        raise FixtureError(f"cannot derive a video id from {url}")
    return tail


def cache_paths(cache: Path, source_url: str) -> tuple[Path, Path]:
    vid = video_id(source_url)
    audio = next(
        (
            path
            for path in (cache / f"{vid}.m4a", cache / f"{vid}.webm", cache / f"{vid}.opus")
            if path.is_file()
        ),
        cache / f"{vid}.m4a",
    )
    return audio, cache / f"{vid}.en.vtt"


def download(source_url: str, cache: Path, *, force: bool) -> tuple[Path, Path]:
    try:
        import yt_dlp
    except ModuleNotFoundError as exc:  # pragma: no cover - dependency hint
        raise SystemExit(
            "yt-dlp is not installed. Run `make fixtures-asr` or add "
            "`--with yt-dlp --with av` to uv run."
        ) from exc

    audio, subtitles = cache_paths(cache, source_url)
    if audio.is_file() and subtitles.is_file() and not force:
        print(f"  cached {audio.name} + {subtitles.name}")
        return audio, subtitles

    cache.mkdir(parents=True, exist_ok=True)
    options = {
        "format": "bestaudio[ext=m4a]/bestaudio",
        "outtmpl": str(cache / "%(id)s.%(ext)s"),
        "writesubtitles": True,
        "writeautomaticsub": False,
        "subtitleslangs": ["en"],
        "subtitlesformat": "vtt",
        "overwrites": force,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        ydl.download([source_url])

    audio, subtitles = cache_paths(cache, source_url)
    if not audio.is_file():
        raise FixtureError(f"no audio downloaded for {source_url}")
    if not subtitles.is_file():
        raise FixtureError(
            f"{source_url} has no uploader-provided English subtitles; "
            "pick another upload or drop the fixture"
        )
    return audio, subtitles


def slice_pcm(path: Path, start: float, end: float) -> bytes:
    """Decode `path` and return the [start, end) window as int16 mono PCM."""
    try:
        import av
    except ModuleNotFoundError as exc:  # pragma: no cover - dependency hint
        raise SystemExit(
            "PyAV is not installed. Run `make fixtures-asr` or add "
            "`--with yt-dlp --with av` to uv run."
        ) from exc

    first = int(round(start * SAMPLE_RATE))
    last = int(round(end * SAMPLE_RATE))
    wanted = max(0, last - first)
    window = np.zeros(wanted, dtype=np.int16)
    position = 0
    written = 0

    with av.open(str(path)) as container:
        if not container.streams.audio:
            raise FixtureError(f"{path} has no audio stream")
        resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
        for frame in container.decode(container.streams.audio[0]):
            for resampled in resampler.resample(frame) or []:
                samples = resampled.to_ndarray().reshape(-1)
                chunk_start, chunk_end = position, position + len(samples)
                position = chunk_end
                overlap_start = max(chunk_start, first)
                overlap_end = min(chunk_end, last)
                if overlap_end <= overlap_start:
                    continue
                source = samples[overlap_start - chunk_start : overlap_end - chunk_start]
                target = overlap_start - first
                window[target : target + len(source)] = source
                written += len(source)
                if position >= last:
                    break
            if position >= last:
                break

    if written < wanted * 0.9:
        raise FixtureError(
            f"{path}: only {written / SAMPLE_RATE:.1f}s of the "
            f"{wanted / SAMPLE_RATE:.1f}s window decoded"
        )
    return window.tobytes()


def find_ffmpeg() -> str | None:
    """A local ffmpeg, or the static binary shipped by imageio-ffmpeg."""
    found = shutil.which("ffmpeg")
    if found:
        return found
    try:
        import imageio_ffmpeg
    except ModuleNotFoundError:
        return None
    return imageio_ffmpeg.get_ffmpeg_exe()


def make_thumbnail(fixture: Fixture, source_url: str, cache: Path, *, force: bool) -> None:
    """Grab one mid-scene frame at 480 px wide for the dashboard card."""
    if fixture.thumbnail is None:
        return
    if fixture.thumbnail.is_file() and not force:
        print(f"  {fixture.thumbnail.name} already exists")
        return
    ffmpeg = find_ffmpeg()
    if ffmpeg is None:
        print("  thumbnail skipped: no ffmpeg (add --with imageio-ffmpeg)")
        return
    if fixture.start is None or fixture.end is None:
        return

    middle = (fixture.start + fixture.end) / 2
    clip = cache / f"thumb-{fixture.id}.mp4"
    command = [
        sys.executable,
        "-m",
        "yt_dlp",
        "-q",
        "--no-warnings",
        "-f",
        "worstvideo[height<=360]/worstvideo/worst",
        "--ffmpeg-location",
        ffmpeg,
        "--download-sections",
        f"*{middle - 2:.1f}-{middle + 2:.1f}",
        "--force-keyframes-at-cuts",
        "--force-overwrites",
        "-o",
        str(clip),
        source_url,
    ]
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode != 0 or not clip.is_file():
        print(f"  thumbnail download failed: {result.stderr.strip()[:160]}")
        return

    fixture.thumbnail.parent.mkdir(parents=True, exist_ok=True)
    extract = [
        ffmpeg,
        "-y",
        "-loglevel",
        "error",
        "-ss",
        "2",
        "-i",
        str(clip),
        "-frames:v",
        "1",
        "-vf",
        "scale=480:-2",
        "-q:v",
        "4",
        str(fixture.thumbnail),
    ]
    extracted = subprocess.run(extract, capture_output=True, text=True)
    clip.unlink(missing_ok=True)
    if extracted.returncode != 0 or not fixture.thumbnail.is_file():
        print(f"  thumbnail extraction failed: {extracted.stderr.strip()[:160]}")
        return
    print(f"  wrote {fixture.thumbnail.relative_to(fixture.thumbnail.parents[1])}")


def build(fixture: Fixture, audio: Path, subtitles: Path, *, force: bool) -> None:
    if fixture.audio.is_file() and not force:
        print(f"  {fixture.audio.name} already exists (use --force to rebuild)")
        return
    if fixture.start is None or fixture.end is None:
        raise FixtureError(f"{fixture.id}: manifest needs start and end seconds")

    pcm = normalise_pcm(slice_pcm(audio, fixture.start, fixture.end))
    write_wav(fixture.audio, pcm)
    cues = parse_vtt(subtitles)
    reference = reference_from_cues(cues, fixture.start, fixture.end)
    if not reference:
        raise FixtureError(f"{fixture.id}: no subtitles inside the chosen window")
    fixture.audio.with_suffix(".txt").write_text(reference + "\n", encoding="utf-8")
    print(
        f"  wrote {fixture.audio.name} "
        f"({len(pcm) / (SAMPLE_RATE * 2):.1f}s, {len(reference.split())} reference words)"
    )


def verify(fixture: Fixture, model: str) -> None:
    """Print a quick WER check so a bad cut or offset is obvious."""
    import asyncio

    from ctra.asr_eval import evaluate
    from ctra.engines import WHISPER_ENGINE, EngineStatus

    engines = EngineStatus(
        asr_engine=WHISPER_ENGINE,
        asr_model=model,
        llm_engine="mock",
        llm_model="mock-reasoner-1",
        asr_available=(WHISPER_ENGINE,),
    )
    result = asyncio.run(evaluate([fixture], models=[model], engines=engines))
    for row in result["rows"]:
        wer = "-" if row["wer"] is None else f"{row['wer'] * 100:.1f}%"
        print(f"  verify {model}: WER {wer}, {row['segments']} segments")
        if row["error"]:
            print(f"  error: {row['error']}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--only", action="append", help="fixture id (repeatable)")
    parser.add_argument("--force", action="store_true", help="recut the fixture audio")
    parser.add_argument("--redownload", action="store_true", help="refresh the source cache")
    parser.add_argument(
        "--no-thumbnails",
        action="store_true",
        help="skip the 480 px scene still used by the dashboard",
    )
    parser.add_argument(
        "--verify",
        metavar="MODEL",
        help="transcribe the fresh fixtures with a Whisper model and print WER",
    )
    args = parser.parse_args(argv)

    fixtures = load_manifest(args.manifest)
    selected = [f for f in fixtures if not args.only or f.id in set(args.only)]
    if not selected:
        print(f"no fixtures matched {args.only}", file=sys.stderr)
        return 1

    print(f"cache: {args.cache}")
    for fixture in selected:
        source_url = str((fixture.source or {}).get("url") or "")
        if not source_url:
            raise FixtureError(f"{fixture.id}: manifest entry has no source.url")
        print(f"{fixture.id} ({fixture.profile}) <- {source_url}")
        audio, subtitles = download(source_url, args.cache, force=args.redownload)
        build(fixture, audio, subtitles, force=args.force)
        if not args.no_thumbnails:
            make_thumbnail(fixture, source_url, args.cache, force=args.force)
        if args.verify:
            verify(fixture, args.verify)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
