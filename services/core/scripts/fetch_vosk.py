"""Download the optional Vosk small English model for local ensemble testing."""

from __future__ import annotations

import argparse
import shutil
import tempfile
import urllib.request
import zipfile
from pathlib import Path

from ctra.asr.catalog import VOSK_MODEL, VOSK_MODEL_URL
from ctra.config import load_settings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", type=Path, help="model directory (default: settings.vosk_dir)")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args(argv)
    target = args.target or load_settings().vosk_dir
    if target.is_dir() and any(target.iterdir()) and not args.force:
        print(f"already present: {target}")
        return 0
    if target.exists():
        shutil.rmtree(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    print(f"downloading {VOSK_MODEL} -> {target}")
    with (
        urllib.request.urlopen(VOSK_MODEL_URL, timeout=300) as response,  # noqa: S310
        tempfile.NamedTemporaryFile(suffix=".zip", delete=False) as handle,
    ):
        shutil.copyfileobj(response, handle)
        archive_path = Path(handle.name)
    try:
        with zipfile.ZipFile(archive_path) as archive:
            archive.extractall(target.parent)
    finally:
        archive_path.unlink(missing_ok=True)
    extracted = target.parent / VOSK_MODEL
    if extracted != target and extracted.exists():
        extracted.rename(target)
    print(f"ready: {target}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
