"""Fetch the modern AMI meeting fixtures for the TRA-3 accuracy page.

The film fixtures pin scenes from public-domain movies. This script adds
contemporary conversational clips from the AMI Meeting Corpus (CC BY 4.0):
2005 multi-speaker meetings with manual word-level transcripts.

Manifest entries opt in with ``source.corpus == "ami"``,
``source.meeting`` (e.g. ``ES2002a``) and ``source.channel`` (the audio
channel, e.g. ``Mix-Headset`` or ``Array1-01``). Each entry's ``start`` and
``end`` are absolute seconds in the meeting. The script downloads the meeting
audio and the manual annotations, slices the window, applies the same level
normalisation as the film fixtures, and rebuilds the reference transcript from
the human word annotations inside the window.

    make fixtures-ami
    # or
    uv run --project services/core python \
        services/core/scripts/fetch_ami_fixtures.py

Only the standard library is needed: the corpus is plain HTTPS.
"""

from __future__ import annotations

import argparse
import shutil
import sys
import tempfile
import urllib.request
import wave
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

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
DEFAULT_CACHE = ROOT / "data" / "fixtures" / "cache" / "ami"

ANNOTATIONS_URL = "https://groups.inf.ed.ac.uk/ami/AMICorpusAnnotations/ami_public_manual_1.6.2.zip"
AUDIO_URL = "https://groups.inf.ed.ac.uk/ami/AMICorpusMirror/amicorpus/{meeting}/audio/{name}.wav"
WORDS_NS = {"nite": "http://nite.sourceforge.net/"}


def download(url: str, target: Path, *, force: bool) -> Path:
    if target.is_file() and not force:
        print(f"  cached {target.name}")
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    print(f"  downloading {url}")
    with (
        urllib.request.urlopen(url, timeout=300) as response,  # noqa: S310 - pinned corpus URL
        tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as handle,
    ):
        shutil.copyfileobj(response, handle)
        temporary = Path(handle.name)
    temporary.replace(target)
    return target


def ami_source(fixture: Fixture) -> tuple[str, str]:
    source: dict[str, Any] = fixture.source or {}
    meeting = str(source.get("meeting") or "").strip()
    channel = str(source.get("channel") or "Mix-Headset").strip()
    if not meeting:
        raise FixtureError(f"fixture '{fixture.id}' has no AMI meeting in its source")
    return meeting, channel


def audio_path(cache: Path, meeting: str, channel: str) -> Path:
    return cache / f"{meeting}.{channel}.wav"


def download_annotations(cache: Path, *, force: bool) -> Path:
    return download(ANNOTATIONS_URL, cache / "ami_public_manual_1.6.2.zip", force=force)


def words_for(meeting: str, archive: Path) -> list[dict[str, Any]]:
    """Load every speaker's manually timed words for one meeting."""
    prefix = f"words/{meeting}."
    words: list[dict[str, Any]] = []
    with zipfile.ZipFile(archive) as bundle:
        names = [name for name in bundle.namelist() if name.startswith(prefix)]
        if not names:
            raise FixtureError(f"no word annotations for meeting '{meeting}' in {archive}")
        for name in names:
            speaker = Path(name).stem.split(".")[1]
            root = ET.fromstring(bundle.read(name))
            for node in root.findall("w", WORDS_NS):
                words.append(
                    {
                        "start": float(node.get("starttime", 0.0)),
                        "end": float(node.get("endtime", 0.0)),
                        "text": node.text or "",
                        "punc": node.get("punc") == "true",
                        "speaker": speaker,
                    }
                )
    words.sort(key=lambda word: (word["start"], word["end"]))
    return words


def reference_from_words(words: list[dict[str, Any]], start: float, end: float) -> str:
    """Detokenise the human annotations that fall inside the clip window."""
    inside = [word for word in words if word["start"] >= start - 1e-6 and word["end"] <= end + 1e-6]
    while inside and inside[0]["punc"]:
        inside.pop(0)
    while inside and inside[-1]["punc"]:
        inside.pop()
    text = ""
    for word in inside:
        token = word["text"].strip()
        if not token:
            continue
        if word["punc"]:
            text += token
        elif text:
            text += f" {token}"
        else:
            text = token
    return text.strip()


def slice_wav(path: Path, start: float, end: float) -> bytes:
    try:
        with wave.open(str(path), "rb") as handle:
            channels = handle.getnchannels()
            width = handle.getsampwidth()
            rate = handle.getframerate()
            first = max(0, round(start * rate))
            last = min(handle.getnframes(), round(end * rate))
            handle.setpos(first)
            pcm = handle.readframes(max(0, last - first))
    except wave.Error as exc:
        raise FixtureError(f"{path} is not a readable WAV file: {exc}") from exc
    if channels != 1 or width != 2 or rate != SAMPLE_RATE:
        raise FixtureError(
            f"{path} must be {SAMPLE_RATE} Hz mono 16-bit PCM "
            f"(got {rate} Hz, {channels} channel(s), {width * 8}-bit)"
        )
    return pcm


def build(fixture: Fixture, cache: Path, words: list[dict[str, Any]]) -> None:
    if fixture.start is None or fixture.end is None:
        raise FixtureError(f"fixture '{fixture.id}' needs start and end seconds")
    meeting, channel = ami_source(fixture)
    path = download(
        AUDIO_URL.format(meeting=meeting, name=f"{meeting}.{channel}"),
        audio_path(cache, meeting, channel),
        force=False,
    )
    pcm = slice_wav(path, fixture.start, fixture.end)
    if not pcm:
        raise FixtureError(f"fixture '{fixture.id}' sliced an empty window")
    reference = reference_from_words(words, fixture.start, fixture.end)
    if not reference:
        raise FixtureError(f"fixture '{fixture.id}' has no words in its window")

    write_wav(fixture.audio, normalise_pcm(pcm))
    fixture.reference_file.parent.mkdir(parents=True, exist_ok=True)
    fixture.reference_file.write_text(reference + "\n", encoding="utf-8")
    seconds = len(pcm) / (SAMPLE_RATE * 2)
    print(f"  {fixture.id}: {seconds:.2f} s, {len(reference.split())} reference words")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--only", action="append", help="fixture id (repeatable)")
    parser.add_argument("--force", action="store_true", help="refresh cached downloads")
    args = parser.parse_args(argv)

    try:
        fixtures = [
            fixture
            for fixture in load_manifest(args.manifest)
            if (fixture.source or {}).get("corpus") == "ami"
        ]
    except FixtureError as exc:
        print(exc, file=sys.stderr)
        return 2
    if args.only:
        wanted = set(args.only)
        fixtures = [fixture for fixture in fixtures if fixture.id in wanted]
    if not fixtures:
        print("no AMI fixtures in the manifest", file=sys.stderr)
        return 2

    args.cache.mkdir(parents=True, exist_ok=True)
    annotations = download_annotations(args.cache, force=args.force)
    by_meeting: dict[str, list[dict[str, Any]]] = {}
    for fixture in fixtures:
        meeting, _ = ami_source(fixture)
        if meeting not in by_meeting:
            print(f"{meeting}: loading manual annotations")
            by_meeting[meeting] = words_for(meeting, annotations)
        build(fixture, args.cache, by_meeting[meeting])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
