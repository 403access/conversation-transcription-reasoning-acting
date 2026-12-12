"""Download the optional Parakeet TDT v3 model for sherpa-onnx.

Usage:
    make models-sherpa
    uv run --project services/core python services/core/scripts/fetch_parakeet.py
"""

from __future__ import annotations

import os
import shutil
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

DIRNAME = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8"
URL = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/{DIRNAME}.tar.bz2"
FILES = ("encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt")


def target_dir() -> Path:
    explicit = os.getenv("CTRA_SHERPA_MODEL_DIR")
    if explicit:
        return Path(explicit).expanduser()
    data_dir = Path(os.getenv("CTRA_DATA_DIR", "./data") or "./data").expanduser()
    return data_dir / "models" / DIRNAME


def already_installed(target: Path) -> bool:
    return target.is_dir() and all((target / name).is_file() for name in FILES)


def download(url: str, destination: Path) -> None:
    with urllib.request.urlopen(url) as response, destination.open("wb") as handle:
        total = int(response.headers.get("Content-Length") or 0)
        done = 0
        step = 0
        while chunk := response.read(1024 * 1024):
            handle.write(chunk)
            done += len(chunk)
            if total:
                percent = int(done * 100 / total)
                if percent >= step + 5:
                    step = percent - percent % 5
                    print(f"  {percent:3d}%  {done / 1024**2:7.1f} / {total / 1024**2:.1f} MB")


def main() -> int:
    target = target_dir()
    if already_installed(target):
        print(f"Parakeet model already installed at {target}")
        return 0

    target.parent.mkdir(parents=True, exist_ok=True)
    free = shutil.disk_usage(target.parent).free
    if free < 900 * 1024**2:
        print(
            f"Not enough free disk space in {target.parent}: "
            f"{free / 1024**3:.1f} GB free, need ~0.9 GB",
            file=sys.stderr,
        )
        return 1

    print(f"Downloading Parakeet TDT 0.6B v3 (int8) to {target}")
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        archive = Path(tmp) / "parakeet.tar.bz2"
        download(URL, archive)
        print("Extracting…")
        with tarfile.open(archive, "r:bz2") as tar:
            tar.extractall(target.parent, filter="data")

    extracted = target.parent / DIRNAME
    if not already_installed(extracted) and target != extracted:
        print(f"Extracted model is incomplete at {extracted}", file=sys.stderr)
        return 1
    if target != extracted:
        if target.exists():
            shutil.rmtree(target)
        extracted.rename(target)

    print(f"Installed Parakeet model at {target}")
    print("Select `sherpa-onnx` as the STT engine in the dashboard to use it.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
