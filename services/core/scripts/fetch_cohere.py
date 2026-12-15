"""Download the optional Cohere Transcribe 14-language model for sherpa-onnx.

Usage:
    make models-cohere
    uv run --project services/core python services/core/scripts/fetch_cohere.py
"""

from __future__ import annotations

import shutil
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

from ctra.asr.catalog import (
    COHERE_MODEL_DIRNAME,
    COHERE_MODEL_FILES,
    COHERE_MODEL_URL,
)
from ctra.config import load_settings


def already_installed(target: Path) -> bool:
    return target.is_dir() and all((target / name).is_file() for name in COHERE_MODEL_FILES)


def download(url: str, destination: Path) -> None:
    with urllib.request.urlopen(url, timeout=300) as response:  # noqa: S310
        total = int(response.headers.get("Content-Length") or 0)
        done = 0
        step = 0
        with destination.open("wb") as handle:
            while chunk := response.read(1024 * 1024):
                handle.write(chunk)
                done += len(chunk)
                if total:
                    percent = int(done * 100 / total)
                    if percent >= step + 5:
                        step = percent - percent % 5
                        print(f"  {percent:3d}%  {done / 1024**2:7.1f} / {total / 1024**2:.1f} MB")


def main() -> int:
    target = load_settings().cohere_dir
    if already_installed(target):
        print(f"Cohere Transcribe model already installed at {target}")
        return 0

    target.parent.mkdir(parents=True, exist_ok=True)
    free = shutil.disk_usage(target.parent).free
    if free < 2200 * 1024**2:
        print(
            f"Not enough free disk space in {target.parent}: "
            f"{free / 1024**3:.1f} GB free, need ~2.2 GB",
            file=sys.stderr,
        )
        return 1

    print(f"Downloading Cohere Transcribe 14-lang (int8) to {target}")
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        archive = Path(tmp) / "cohere-transcribe.tar.bz2"
        download(COHERE_MODEL_URL, archive)
        print("Extracting…")
        with tarfile.open(archive, "r:bz2") as tar:
            tar.extractall(target.parent, filter="data")

    extracted = target.parent / COHERE_MODEL_DIRNAME
    if not already_installed(extracted):
        print(f"Extracted model is incomplete at {extracted}", file=sys.stderr)
        return 1
    if target != extracted:
        if target.exists():
            shutil.rmtree(target)
        extracted.rename(target)

    print(f"Installed Cohere Transcribe model at {target}")
    print("Select `cohere-transcribe` as the STT engine or add the model to asr_ensemble.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
