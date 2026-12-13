"""Fetch the FLEURS read-speech fixtures for the accuracy catalog.

The catalog already carries film, talk, lecture and meeting audio. FLEURS adds
modern multilingual read speech: studio recordings from 2022 with human-written
transcriptions, released under CC BY 4.0.

Manifest entries opt in with ``source.corpus == "fleurs"``,
``source.locale`` (e.g. ``nl_nl``), ``source.split`` (``dev``) and
``source.rows`` (the pinned utterance filenames). The script downloads the
split's TSV and audio archive once, concatenates the pinned utterances with
short gaps, and rebuilds the reference from the TSV transcriptions.

    make fixtures-fleurs
    # or
    uv run --project services/core python \
        services/core/scripts/fetch_fleurs_fixtures.py

Only the standard library, numpy (runtime dependency) and the dataset's HTTPS
endpoints are needed.
"""

from __future__ import annotations

import argparse
import csv
import shutil
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path
from typing import Any

import numpy as np

from ctra.asr_eval import (
    SAMPLE_RATE,
    Fixture,
    FixtureError,
    load_manifest,
    normalise_pcm,
    write_wav,
)

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_MANIFEST = ROOT / "services" / "core" / "fixtures" / "asr" / "manifest.json"
DEFAULT_CACHE = ROOT / "data" / "fixtures" / "cache" / "fleurs"
BASE_URL = "https://huggingface.co/datasets/google/fleurs/resolve/main/data/{locale}"
GAP_SECONDS = 0.30
PAD_SECONDS = 0.20


def download(url: str, target: Path, *, force: bool) -> Path:
    if target.is_file() and not force:
        print(f"  cached {target.name}")
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    print(f"  downloading {url}")
    with (
        urllib.request.urlopen(url, timeout=300) as response,  # noqa: S310 - pinned dataset URL
        tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as handle,
    ):
        shutil.copyfileobj(response, handle)
        temporary = Path(handle.name)
    temporary.replace(target)
    return target


def split_paths(cache: Path, locale: str, split: str) -> tuple[Path, Path]:
    return cache / f"{locale}-{split}.tsv", cache / f"{locale}-{split}.tar.gz"


def load_rows(path: Path) -> dict[str, dict[str, Any]]:
    rows: dict[str, dict[str, Any]] = {}
    with path.open(encoding="utf-8", newline="") as handle:
        for fields in csv.reader(handle, delimiter="\t"):
            if len(fields) < 7:
                continue
            rows[fields[1]] = {
                "filename": fields[1],
                "transcription": fields[2].strip(),
                "samples": int(fields[5]),
            }
    if not rows:
        raise FixtureError(f"{path} has no FLEURS rows")
    return rows


def fetch_wavs(locale: str, split: str, names: set[str], cache: Path, *, force: bool) -> Path:
    """Stream the split archive and keep only the pinned WAVs."""
    directory = cache / "wavs" / f"{locale}-{split}"
    missing = {name for name in names if force or not (directory / name).is_file()}
    if not missing:
        print(f"  cached {len(names)} {locale} WAVs")
        return directory

    directory.mkdir(parents=True, exist_ok=True)
    url = BASE_URL.format(locale=locale) + f"/audio/{split}.tar.gz"
    print(f"  streaming {url} for {len(missing)} WAVs")
    with (
        urllib.request.urlopen(url, timeout=600) as response,  # noqa: S310 - pinned dataset URL
        tarfile.open(fileobj=response, mode="r|gz") as archive,
    ):
        for member in archive:
            name = Path(member.name).name
            if name not in missing:
                continue
            extracted = archive.extractfile(member)
            if extracted is None:
                continue
            (directory / name).write_bytes(extracted.read())
            missing.discard(name)
            if not missing:
                break
    if missing:
        raise FixtureError(f"{locale} {split} archive is missing {len(missing)} pinned WAVs")
    return directory


def read_wav(path: Path) -> bytes:
    """Read FLEURS audio and return canonical 16-bit mono PCM.

    The dataset ships 32-bit float WAVs, which the standard `wave` module
    cannot open, so parse the RIFF chunks and convert to int16 here.
    """
    data = path.read_bytes()
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise FixtureError(f"{path} is not a RIFF/WAVE file")
    fmt: tuple[int, int, int, int] | None = None
    frames: bytes | None = None
    position = 12
    while position + 8 <= len(data):
        chunk_id = data[position : position + 4]
        size = int.from_bytes(data[position + 4 : position + 8], "little")
        body = position + 8
        payload = data[body : body + size]
        if chunk_id == b"fmt " and len(payload) >= 16:
            format_tag = int.from_bytes(payload[0:2], "little")
            channels = int.from_bytes(payload[2:4], "little")
            rate = int.from_bytes(payload[4:8], "little")
            bits = int.from_bytes(payload[14:16], "little")
            fmt = (format_tag, channels, rate, bits)
        elif chunk_id == b"data":
            frames = payload
        position = body + size + (size & 1)
    if fmt is None or frames is None:
        raise FixtureError(f"{path} has no fmt/data chunk")
    format_tag, channels, rate, bits = fmt
    if channels != 1 or rate != SAMPLE_RATE:
        raise FixtureError(
            f"{path} must be mono {SAMPLE_RATE} Hz (got {rate} Hz, {channels} channel(s))"
        )
    if format_tag == 3 and bits == 32:
        samples = np.frombuffer(frames, dtype="<f4")
        return (np.clip(samples, -1.0, 1.0) * 32767).astype(np.int16).tobytes()
    if format_tag == 1 and bits == 16:
        return frames
    raise FixtureError(f"{path} uses unsupported WAV format {format_tag}/{bits}-bit")


def build(fixture: Fixture, cache: Path, rows: dict[str, dict[str, Any]]) -> None:
    locale = str(fixture.source.get("locale") or "")
    split = str(fixture.source.get("split") or "dev")
    names = [str(name) for name in fixture.source.get("rows") or []]
    if not locale or not names:
        raise FixtureError(f"fixture '{fixture.id}' needs source.locale and source.rows")

    missing = [name for name in names if name not in rows]
    if missing:
        raise FixtureError(f"{locale} {split} TSV is missing {missing[0]}")
    names_set = set(names)
    directory = fetch_wavs(locale, split, names_set, cache, force=False)

    silence = np.zeros(int(SAMPLE_RATE * GAP_SECONDS), dtype=np.int16).tobytes()
    pad = np.zeros(int(SAMPLE_RATE * PAD_SECONDS), dtype=np.int16).tobytes()
    # FLEURS speakers arrive at very different levels; normalise each sentence
    # first so the energy VAD sees the whole clip, not just the loudest reader.
    frames = [normalise_pcm(read_wav(directory / name)) for name in names]
    pcm = pad + silence.join(frames) + pad
    reference = " ".join(rows[name]["transcription"] for name in names)

    write_wav(fixture.audio, normalise_pcm(pcm))
    fixture.reference_file.parent.mkdir(parents=True, exist_ok=True)
    fixture.reference_file.write_text(reference + "\n", encoding="utf-8")

    seconds = len(pcm) / (SAMPLE_RATE * 2)
    expected = (fixture.end - fixture.start) if fixture.start is not None and fixture.end else None
    if expected is not None and abs(seconds - expected) > 0.11:
        raise FixtureError(
            f"fixture '{fixture.id}' wrote {seconds:.2f} s but the manifest says {expected:.2f} s"
        )
    print(f"  {fixture.id}: {seconds:.2f} s, {len(reference.split())} reference words")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--only", action="append", help="fixture id (repeatable)")
    parser.add_argument("--force", action="store_true", help="refresh cached TSV and audio")
    args = parser.parse_args(argv)

    try:
        fixtures = [
            fixture
            for fixture in load_manifest(args.manifest)
            if (fixture.source or {}).get("corpus") == "fleurs"
        ]
    except FixtureError as exc:
        print(exc, file=sys.stderr)
        return 2
    if args.only:
        wanted = set(args.only)
        fixtures = [fixture for fixture in fixtures if fixture.id in wanted]
    if not fixtures:
        print("no FLEURS fixtures in the manifest", file=sys.stderr)
        return 2

    by_split: dict[tuple[str, str], dict[str, dict[str, Any]]] = {}
    names_by_split: dict[tuple[str, str], set[str]] = {}
    for fixture in fixtures:
        locale = str(fixture.source.get("locale") or "")
        split = str(fixture.source.get("split") or "dev")
        key = (locale, split)
        if key not in by_split:
            tsv, _ = split_paths(args.cache, locale, split)
            download(BASE_URL.format(locale=locale) + f"/{split}.tsv", tsv, force=args.force)
            by_split[key] = load_rows(tsv)
            names_by_split[key] = set()
        names_by_split[key].update(str(name) for name in fixture.source.get("rows") or [])

    for key, names in names_by_split.items():
        locale, split = key
        fetch_wavs(locale, split, names, args.cache, force=args.force)

    for fixture in fixtures:
        locale = str(fixture.source.get("locale") or "")
        split = str(fixture.source.get("split") or "dev")
        build(fixture, args.cache, by_split[(locale, split)])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
