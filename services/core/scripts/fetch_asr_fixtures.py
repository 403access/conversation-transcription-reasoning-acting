"""Fetch the TRA-3 ASR fixtures from public media sources.

The manifest in `services/core/fixtures/asr/manifest.json` pins one speech
window per fixture. Windows come from YouTube, Vimeo, archive.org and the AMI
Meeting Corpus; each one carries a human-written transcript:

* YouTube/Vimeo uploads contribute their uploader-provided subtitle track.
* AMI contributes manual word-level annotations (see `fetch_ami_fixtures.py`).

Two acquisition modes keep the cache small:

* **section** (default for new entries): download only the pinned window plus a
  few seconds of padding with yt-dlp/ffmpeg, then trim to the canonical PCM.
* **full**: if a complete source file was already cached by an older run, slice
  the window from it without downloading again.

Requires `yt-dlp`, `av` and `imageio-ffmpeg`, which stay out of the runtime
dependencies:

    make fixtures-asr
    # or
    uv run --project services/core --with yt-dlp --with av --with imageio-ffmpeg \
        python services/core/scripts/fetch_asr_fixtures.py

Sources are public-domain, CC-licensed or otherwise reusable; check the licence
note on each manifest entry before adding another one.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import numpy as np

from ctra.asr_eval import (
    SAMPLE_RATE,
    Cue,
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
SECTION_PADDING = 4.0
SUBTITLE_LANGS = ("en", "en-GB", "en-US")
AUDIO_SUFFIXES = (".m4a", ".webm", ".opus", ".mp4", ".mp3", ".wav", ".aac", ".ogg")


def video_id(url: str) -> str:
    tail = url.rsplit("=", 1)[-1] if "=" in url else url.rsplit("/", 1)[-1]
    tail = tail.split("&", 1)[0].strip("/")
    if not tail:
        raise FixtureError(f"cannot derive a video id from {url}")
    return tail


def subtitle_language(fixture: Fixture) -> str:
    """The caption track language, defaulting to the fixture's spoken language."""
    value = str(
        (fixture.content or {}).get("caption_lang")
        or (fixture.source or {}).get("captions_lang")
        or fixture.language
        or "en"
    ).strip()
    return "en" if value.startswith("en") else value.split("-", 1)[0]


def _subtitle_candidates(vid: str, lang: str) -> tuple[str, ...]:
    if lang == "en":
        return (f"{vid}.en.vtt", f"{vid}.en-US.vtt", f"{vid}.en-GB.vtt")
    return (f"{vid}.{lang}.vtt",)


def full_audio_path(cache: Path, source_url: str) -> Path:
    vid = video_id(source_url)
    existing = [cache / f"{vid}{suffix}" for suffix in AUDIO_SUFFIXES]
    return next((path for path in existing if path.is_file()), cache / f"{vid}.m4a")


def legacy_subtitles_path(cache: Path, source_url: str) -> Path:
    return cache / f"{video_id(source_url)}.en.vtt"


def subtitles_dir(cache: Path) -> Path:
    return cache / "subtitles"


def section_dir(cache: Path, fixture: Fixture) -> Path:
    start = int(round(fixture.start or 0))
    end = int(round(fixture.end or 0))
    return cache / "sections" / f"{video_id(str(fixture.source.get('url') or ''))}-{start}-{end}"


def poster_dir(cache: Path) -> Path:
    return cache / "thumbnails"


def _find_first(directory: Path, pattern: str) -> Path | None:
    if not directory.is_dir():
        return None
    for path in sorted(directory.glob(pattern)):
        if path.is_file():
            return path
    return None


def find_cached_subtitles(cache: Path, source_url: str, lang: str = "en") -> Path | None:
    legacy = legacy_subtitles_path(cache, source_url)
    if lang == "en" and legacy.is_file():
        return legacy
    vid = video_id(source_url)
    directory = subtitles_dir(cache)
    for name in _subtitle_candidates(vid, lang):
        candidate = directory / name
        if candidate.is_file():
            return candidate
    return _find_first(directory, f"{vid}.{lang}*.vtt") or (
        _find_first(directory, f"{vid}.{lang}-*.vtt") if lang != "en" else None
    )


def find_cached_section(cache: Path, fixture: Fixture) -> Path | None:
    directory = section_dir(cache, fixture)
    for suffix in AUDIO_SUFFIXES:
        candidate = directory / f"audio{suffix}"
        if candidate.is_file():
            return candidate
    return _find_first(directory, "audio.*")


def _yt_dlp():
    try:
        import yt_dlp
    except ModuleNotFoundError as exc:  # pragma: no cover - dependency hint
        raise SystemExit(
            "yt-dlp is not installed. Run `make fixtures-asr` or add "
            "`--with yt-dlp --with av` to uv run."
        ) from exc
    return yt_dlp


def _ffmpeg_location() -> str | None:
    found = shutil.which("ffmpeg")
    if found:
        return found
    try:
        import imageio_ffmpeg
    except ModuleNotFoundError:
        return None
    exe = imageio_ffmpeg.get_ffmpeg_exe()
    # yt-dlp's section downloader looks for a binary literally named `ffmpeg`
    # on PATH, ignoring ffmpeg_location, so expose the bundled build under
    # that name in a private bin directory.
    bindir = Path(tempfile.gettempdir()) / "ctra-ffmpeg-bin"
    bindir.mkdir(parents=True, exist_ok=True)
    link = bindir / "ffmpeg"
    if not link.exists():
        try:
            link.symlink_to(exe)
        except OSError:
            shutil.copyfile(exe, link)
            link.chmod(0o755)
    os.environ["PATH"] = f"{bindir}{os.pathsep}{os.environ.get('PATH', '')}"
    return str(link)


def download(source_url: str, cache: Path, *, force: bool) -> tuple[Path, Path]:
    """Legacy full-file download, kept for sources that need repeated windows."""
    yt_dlp = _yt_dlp()
    audio = full_audio_path(cache, source_url)
    subtitles = find_cached_subtitles(cache, source_url)
    if audio.is_file() and subtitles is not None and not force:
        print(f"  cached {audio.name} + {subtitles.name}")
        return audio, subtitles

    cache.mkdir(parents=True, exist_ok=True)
    ffmpeg = _ffmpeg_location()
    options: dict[str, Any] = {
        "format": "bestaudio[ext=m4a]/bestaudio",
        "outtmpl": str(cache / "%(id)s.%(ext)s"),
        "writesubtitles": True,
        "writeautomaticsub": False,
        "subtitleslangs": list(SUBTITLE_LANGS),
        "subtitlesformat": "vtt",
        "overwrites": force,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
    }
    if ffmpeg:
        options["ffmpeg_location"] = ffmpeg
    with yt_dlp.YoutubeDL(options) as ydl:
        ydl.download([source_url])

    audio = full_audio_path(cache, source_url)
    subtitles = find_cached_subtitles(cache, source_url)
    if not audio.is_file():
        raise FixtureError(f"no audio downloaded for {source_url}")
    if subtitles is None:
        raise FixtureError(
            f"{source_url} has no uploader-provided English subtitles; "
            "pick another upload or drop the fixture"
        )
    return audio, subtitles


def _manual_subtitle_keys(source_url: str, lang: str) -> list[str]:
    """Exact uploader subtitle keys, including odd codes like `en-abc123`."""
    yt_dlp = _yt_dlp()
    options = {
        "skip_download": True,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "socket_timeout": 120,
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(source_url, download=False)
    tracks = info.get("subtitles") or {}
    return [
        key
        for key in tracks
        if key == lang or key.startswith(f"{lang}-") or key.startswith(f"{lang}_")
    ]


def download_subtitles(source_url: str, cache: Path, *, lang: str = "en", force: bool) -> Path:
    """Fetch only the human-written subtitle track (a few kilobytes)."""
    cached = find_cached_subtitles(cache, source_url, lang)
    if cached is not None and not force:
        print(f"  cached subtitles {cached.name}")
        return cached

    yt_dlp = _yt_dlp()
    directory = subtitles_dir(cache)
    directory.mkdir(parents=True, exist_ok=True)
    try:
        keys = _manual_subtitle_keys(source_url, lang)
    except Exception:  # noqa: BLE001 - the download call surfaces the real error
        keys = []
    wanted = keys or (list(SUBTITLE_LANGS) if lang == "en" else [lang])
    options: dict[str, Any] = {
        "skip_download": True,
        "writesubtitles": True,
        "writeautomaticsub": False,
        "subtitleslangs": wanted,
        "subtitlesformat": "vtt",
        "outtmpl": str(directory / "%(id)s.%(ext)s"),
        "overwrites": force,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "socket_timeout": 120,
        "retries": 4,
        "fragment_retries": 4,
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        ydl.download([source_url])

    cached = find_cached_subtitles(cache, source_url, lang)
    if cached is None:
        raise FixtureError(
            f"{source_url} has no uploader-provided '{lang}' subtitles; "
            "pick another upload or drop the fixture"
        )
    return cached


def download_section(source_url: str, cache: Path, fixture: Fixture, *, force: bool) -> Path:
    """Download only the padded fixture window as compressed audio."""
    if fixture.start is None or fixture.end is None:
        raise FixtureError(f"{fixture.id}: manifest needs start and end seconds")
    cached = find_cached_section(cache, fixture)
    if cached is not None and not force:
        print(f"  cached section {cached.name}")
        return cached

    yt_dlp = _yt_dlp()
    directory = section_dir(cache, fixture)
    directory.mkdir(parents=True, exist_ok=True)
    first = max(0.0, fixture.start - SECTION_PADDING)
    last = fixture.end + SECTION_PADDING
    ffmpeg = _ffmpeg_location()
    options: dict[str, Any] = {
        "format": "bestaudio[ext=m4a]/bestaudio/best",
        "outtmpl": str(directory / "audio.%(ext)s"),
        "download_ranges": lambda _info, _ydl: [
            {"start_time": first, "end_time": last},
        ],
        "force_keyframes_at_cuts": False,
        "overwrites": force,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
    }
    if ffmpeg:
        options["ffmpeg_location"] = ffmpeg
    print(f"  downloading section {first:.1f}s–{last:.1f}s")
    with yt_dlp.YoutubeDL(options) as ydl:
        ydl.download([source_url])

    cached = find_cached_section(cache, fixture)
    if cached is None:
        raise FixtureError(f"no section downloaded for {source_url}")
    return cached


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
    return _ffmpeg_location()


def download_poster(cache: Path, source_url: str, *, force: bool) -> Path | None:
    """Fetch the upload's own poster image, converted to JPEG."""
    directory = poster_dir(cache)
    directory.mkdir(parents=True, exist_ok=True)
    vid = video_id(source_url)
    cached = _find_first(directory, f"{vid}*.jpg")
    if cached is not None and not force:
        print(f"  cached poster {cached.name}")
        return cached

    # YouTube's static thumbnail CDN is much cheaper than a yt-dlp round-trip
    # and works even when the extractor strips the thumbnail list.
    if "youtube.com" in source_url or "youtu.be" in source_url:
        import urllib.request

        target = directory / f"{vid}.jpg"
        for name in ("hq720.jpg", "hqdefault.jpg", "mqdefault.jpg"):
            try:
                with urllib.request.urlopen(  # noqa: S310 - fixed YouTube image CDN
                    f"https://i.ytimg.com/vi/{vid}/{name}", timeout=30
                ) as response:
                    data = response.read()
            except Exception:  # noqa: BLE001 - try the next size
                continue
            if data:
                target.write_bytes(data)
                print(f"  poster {target.name} ({len(data) // 1024} kB)")
                return target

    yt_dlp = _yt_dlp()
    ffmpeg = _ffmpeg_location()
    options: dict[str, Any] = {
        "skip_download": True,
        "writethumbnail": True,
        "convert_thumbnails": "jpg",
        "outtmpl": str(directory / "%(id)s.%(ext)s"),
        "overwrites": force,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
    }
    if ffmpeg:
        options["ffmpeg_location"] = ffmpeg
    with yt_dlp.YoutubeDL(options) as ydl:
        ydl.download([source_url])
    return _find_first(directory, f"{vid}*.jpg")


def make_thumbnail(
    fixture: Fixture,
    source_url: str,
    cache: Path,
    *,
    force: bool,
    scene_frame: bool = False,
) -> None:
    """Write a 480 px-wide poster or mid-scene frame for the dashboard card."""
    if fixture.thumbnail is None:
        return
    if fixture.thumbnail.is_file() and not force:
        print(f"  {fixture.thumbnail.name} already exists")
        return
    fixture.thumbnail.parent.mkdir(parents=True, exist_ok=True)

    if not scene_frame:
        poster = download_poster(cache, source_url, force=force)
        if poster is None:
            print("  poster skipped: no thumbnail on the upload")
            return
        shutil.copyfile(poster, fixture.thumbnail)
        print(f"  wrote {fixture.thumbnail.name} (poster)")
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


def load_cues(cache: Path, source_url: str, lang: str = "en") -> list[Cue]:
    subtitles = find_cached_subtitles(cache, source_url, lang)
    if subtitles is None:
        subtitles = download_subtitles(source_url, cache, lang=lang, force=False)
    return parse_vtt(subtitles)


def pick_window(cues: list[Cue], target: float) -> tuple[float, float, int]:
    """Choose the densest speech window of roughly `target` seconds.

    Starts only at cue boundaries so the reference transcript is complete on
    both sides, then scores candidate windows by spoken words and cue coverage.
    """
    if not cues:
        raise FixtureError("cannot plan a window without subtitle cues")
    usable = [cue for cue in cues if cue.end > cue.start]
    if not usable:
        raise FixtureError("subtitle track has no timed speech")
    best: tuple[float, float, int] | None = None
    best_score = -1.0
    for cue in usable:
        start = cue.start
        end = start + target
        inside = [
            item
            for item in usable
            if item.start >= start - 0.05 and item.end <= end + 0.05
        ]
        if len(inside) < 2:
            continue
        words = sum(len(item.text.split()) for item in inside)
        covered = sum(item.end - item.start for item in inside)
        span = max(item.end for item in inside) - start
        score = words * (covered / max(span, 0.1)) ** 0.5
        if score > best_score:
            best_score = score
            best = (round(start, 2), round(inside[-1].end, 2), words)
    if best is None:
        raise FixtureError(
            f"no {target:.0f}s window with at least two cues in the subtitle track"
        )
    return best


def build(
    fixture: Fixture,
    audio: Path,
    subtitles: Path,
    *,
    offset: float = 0.0,
    force: bool = False,
) -> None:
    if fixture.audio.is_file() and not force:
        print(f"  {fixture.audio.name} already exists (use --force to rebuild)")
        return
    if fixture.start is None or fixture.end is None:
        raise FixtureError(f"{fixture.id}: manifest needs start and end seconds")

    duration = fixture.end - fixture.start
    pcm = normalise_pcm(slice_pcm(audio, offset, offset + duration))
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


def plan_windows(fixtures: list[Fixture], cache: Path, targets: dict[str, float]) -> None:
    """Print one JSON object per fixture with a mechanically chosen window."""
    for fixture in fixtures:
        url = str((fixture.source or {}).get("url") or "")
        if not url:
            print(json.dumps({"id": fixture.id, "error": "no source.url"}))
            continue
        target = targets.get(fixture.id, 45.0)
        try:
            cues = load_cues(cache, url, subtitle_language(fixture))
            start, end, words = pick_window(cues, target)
            print(
                json.dumps(
                    {
                        "id": fixture.id,
                        "start": start,
                        "end": end,
                        "target_s": target,
                        "words": words,
                        "cues": len(cues),
                    }
                )
            )
        except FixtureError as exc:
            print(json.dumps({"id": fixture.id, "error": str(exc)}))
        except Exception as exc:  # noqa: BLE001 - one bad source must not stop the plan
            print(json.dumps({"id": fixture.id, "error": f"{exc.__class__.__name__}: {exc}"}))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--only", action="append", help="fixture id (repeatable)")
    parser.add_argument("--force", action="store_true", help="recut the fixture audio")
    parser.add_argument("--redownload", action="store_true", help="refresh the source cache")
    parser.add_argument(
        "--full-download",
        action="store_true",
        help="download whole source files instead of pinned sections",
    )
    parser.add_argument(
        "--scene-thumbnails",
        action="store_true",
        help="grab a mid-scene frame instead of the upload poster",
    )
    parser.add_argument(
        "--no-thumbnails",
        action="store_true",
        help="skip the 480 px still used by the dashboard",
    )
    parser.add_argument(
        "--plan",
        action="store_true",
        help="print a mechanically picked subtitle window per fixture and exit",
    )
    parser.add_argument(
        "--target",
        action="append",
        default=[],
        metavar="ID=SECONDS",
        help="target window length for --plan (repeatable)",
    )
    parser.add_argument(
        "--verify",
        metavar="MODEL",
        help="transcribe the fresh fixtures with a Whisper model and print WER",
    )
    args = parser.parse_args(argv)

    fixtures = load_manifest(args.manifest)
    wanted = set(args.only or [])
    # Corpus-backed fixtures have their own fetchers; this one handles uploads.
    selected = [
        f
        for f in fixtures
        if not (f.source or {}).get("corpus") and (not wanted or f.id in wanted)
    ]
    if not selected:
        print(f"no fixtures matched {args.only}", file=sys.stderr)
        return 1

    if args.plan:
        targets: dict[str, float] = {}
        for item in args.target:
            fixture_id, _, value = item.partition("=")
            if fixture_id and value:
                targets[fixture_id] = float(value)
        plan_windows(selected, args.cache, targets)
        return 0

    print(f"cache: {args.cache}")
    failures: list[tuple[str, str]] = []
    for fixture in selected:
        source_url = str((fixture.source or {}).get("url") or "")
        if not source_url:
            failures.append((fixture.id, "manifest entry has no source.url"))
            print(f"  {fixture.id}: manifest entry has no source.url", file=sys.stderr)
            continue
        platform = str((fixture.source or {}).get("platform") or "youtube")
        lang = subtitle_language(fixture)
        print(f"{fixture.id} ({fixture.profile}, {platform}, {lang}) <- {source_url}")
        try:
            if fixture.audio.is_file() and not args.force:
                print(f"  {fixture.audio.name} already exists (use --force to rebuild)")
                if not args.no_thumbnails:
                    make_thumbnail(
                        fixture,
                        source_url,
                        args.cache,
                        force=False,
                        scene_frame=args.scene_thumbnails,
                    )
                continue
            subtitles = download_subtitles(
                source_url, args.cache, lang=lang, force=args.redownload
            )
            if not args.full_download and find_cached_section(args.cache, fixture) is None:
                audio = download_section(source_url, args.cache, fixture, force=args.redownload)
                offset = SECTION_PADDING
            else:
                audio, subtitles = download(source_url, args.cache, force=args.redownload)
                offset = 0.0
            build(fixture, audio, subtitles, offset=offset, force=args.force)
            if not args.no_thumbnails:
                make_thumbnail(
                    fixture,
                    source_url,
                    args.cache,
                    force=args.force,
                    scene_frame=args.scene_thumbnails,
                )
            if args.verify:
                verify(fixture, args.verify)
        except Exception as exc:  # noqa: BLE001 - keep going, report at the end
            summary = str(exc).strip()
            detail = summary.splitlines()[-1] if summary else exc.__class__.__name__
            failures.append((fixture.id, detail))
            print(f"  FAILED {fixture.id}: {detail}", file=sys.stderr)

    if failures:
        print(f"\n{len(failures)} fixture(s) failed:", file=sys.stderr)
        for fixture_id, detail in failures:
            print(f"  {fixture_id}: {detail}", file=sys.stderr)
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
