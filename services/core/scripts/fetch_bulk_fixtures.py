"""Fetch on-demand audio for the bulk accuracy catalog.

The bulk additions keep git small: the manifest, references and this script are
committed, while the WAVs live under `services/core/fixtures/asr/media/`
(ignored by git). Run the matching target before evaluating or playing them:

    make fixtures-bulk     # LibriSpeech, MLS and VoxPopuli
    make fixtures-fleurs   # FLEURS
    make fixtures-ami      # AMI meetings

Rows-based corpora (LibriSpeech, Multilingual LibriSpeech) are pinned by
split offset and count and fetched through the Hugging Face dataset viewer.
VoxPopuli is pinned by `audio_id` and read from its remote Parquet shard with
DuckDB. AMI and FLEURS have their own scripts.
"""

from __future__ import annotations

import argparse
import io
import json
import sys
import time
import urllib.error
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
ROWS_API = "https://datasets-server.huggingface.co/rows"
GAP_SECONDS = 0.20
PAD_SECONDS = 0.20
BULK_CORPORA = {"librispeech", "mls", "edacc", "voxpopuli"}


def http_bytes(url: str, timeout: int = 300) -> bytes:
    for attempt in range(6):
        try:
            with urllib.request.urlopen(url, timeout=timeout) as response:  # noqa: S310 - pinned dataset URL
                return response.read()
        except urllib.error.HTTPError as exc:
            if exc.code != 429 or attempt == 5:
                raise
            wait = int(exc.headers.get("Retry-After") or 30)
            print(f"  rate limited by the dataset host, waiting {wait}s", file=sys.stderr)
            time.sleep(min(wait, 120))
    raise RuntimeError("unreachable")


def http_json(url: str) -> dict[str, Any]:
    return json.loads(http_bytes(url).decode("utf-8"))


def rows_payload(source: dict[str, Any]) -> list[dict[str, Any]]:
    url = (
        f"{ROWS_API}?dataset={source['dataset']}&config={source['config']}"
        f"&split={source['split']}&offset={source['row']}&length={source['count']}"
    )
    payload = http_json(url)
    rows = [entry["row"] for entry in payload.get("rows", [])]
    if len(rows) < int(source["count"]):
        raise FixtureError(f"rows API returned {len(rows)} of {source['count']} rows")
    return rows


def audio_url(audio: Any) -> str:
    if isinstance(audio, list) and audio:
        return str(audio[0]["src"])
    if isinstance(audio, dict) and audio.get("src"):
        return str(audio["src"])
    raise FixtureError("row has no audio URL")


def decode_audio(data: bytes) -> bytes:
    """Decode WAV/FLAC/Opus to 16 kHz mono signed 16-bit PCM."""
    import av

    chunks: list[bytes] = []
    with av.open(io.BytesIO(data)) as container:
        stream = container.streams.audio[0]
        resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
        for frame in container.decode(stream):
            chunks.extend(out.to_ndarray().tobytes() for out in resampler.resample(frame))
        chunks.extend(out.to_ndarray().tobytes() for out in resampler.resample(None))
    return b"".join(chunks)


def rows_audio(source: dict[str, Any]) -> tuple[list[bytes], list[str]]:
    frames: list[bytes] = []
    texts: list[str] = []
    for row in rows_payload(source):
        frames.append(decode_audio(http_bytes(audio_url(row["audio"]))))
        text = row.get("text") or row.get("transcript") or row.get("normalized_text") or ""
        texts.append(str(text).strip())
    return frames, texts


_DUCK: Any = None


def _duck() -> Any:
    """One DuckDB connection keeps the remote Parquet footer/index cached."""
    global _DUCK
    if _DUCK is not None:
        return _DUCK
    try:
        import duckdb
    except ModuleNotFoundError as exc:  # pragma: no cover - dependency hint
        raise SystemExit(
            "duckdb is not installed. Run `make fixtures-bulk` or add `--with duckdb`."
        ) from exc
    _DUCK = duckdb.connect()
    _DUCK.execute("INSTALL httpfs; LOAD httpfs")
    return _DUCK


def voxpopuli_audio(source: dict[str, Any]) -> tuple[list[bytes], list[str]]:
    rows = (
        _duck()
        .execute(
            f"SELECT audio, normalized_text FROM read_parquet('{source['parquet']}') "
            f"LIMIT {int(source['count'])} OFFSET {int(source['row'])}"
        )
        .fetchall()
    )
    if len(rows) < int(source["count"]):
        raise FixtureError(f"VoxPopuli parquet returned {len(rows)} of {source['count']} rows")
    frames: list[bytes] = []
    texts: list[str] = []
    for audio, text in rows:
        blob = audio["bytes"] if isinstance(audio, dict) else audio
        frames.append(decode_audio(bytes(blob)))
        texts.append(str(text).strip())
    return frames, texts


def assemble(frames: list[bytes]) -> bytes:
    silence = np.zeros(int(SAMPLE_RATE * GAP_SECONDS), dtype=np.int16).tobytes()
    pad = np.zeros(int(SAMPLE_RATE * PAD_SECONDS), dtype=np.int16).tobytes()
    return pad + silence.join(frames) + pad


def build(fixture: Fixture) -> None:
    source = fixture.source
    corpus = str(source.get("corpus") or "")
    if corpus in {"librispeech", "mls", "edacc"}:
        frames, texts = rows_audio(source)
    elif corpus == "voxpopuli":
        frames, texts = voxpopuli_audio(source)
    else:
        raise FixtureError(f"fixture '{fixture.id}' has unsupported corpus '{corpus}'")

    pcm = assemble(frames)
    write_wav(fixture.audio, normalise_pcm(pcm))
    fixture.reference_file.parent.mkdir(parents=True, exist_ok=True)
    fixture.reference_file.write_text(" ".join(texts) + "\n", encoding="utf-8")
    print(f"  {fixture.id}: {len(pcm) / (SAMPLE_RATE * 2):.2f} s, {len(frames)} rows")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--only", action="append", help="fixture id (repeatable)")
    args = parser.parse_args(argv)

    try:
        fixtures = [
            fixture
            for fixture in load_manifest(args.manifest)
            if (fixture.source or {}).get("corpus") in BULK_CORPORA
        ]
    except FixtureError as exc:
        print(exc, file=sys.stderr)
        return 2
    if args.only:
        wanted = set(args.only)
        fixtures = [fixture for fixture in fixtures if fixture.id in wanted]
    if not fixtures:
        print("no bulk fixtures in the manifest", file=sys.stderr)
        return 2

    for fixture in fixtures:
        build(fixture)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
