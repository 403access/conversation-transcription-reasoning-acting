"""Download an optional Piper TTS voice model.

Usage:
    make models-piper
    uv run --project services/core python services/core/scripts/fetch_piper_voice.py de_DE-thorsten-high

Voice models are hosted by the Piper project on Hugging Face. Each voice keeps
its own dataset/model licence; check the voice card before redistributing it.
"""

from __future__ import annotations

import os
import re
import shutil
import sys
import urllib.request
from pathlib import Path

DEFAULT_VOICE = "de_DE-thorsten-high"
VOICE_RE = re.compile(
    r"^(?P<locale>[a-z]{2,3}_[A-Z]{2})-(?P<speaker>.+)-(?P<quality>low|medium|high)$"
)
BASE_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/main"


def target_dir() -> Path:
    explicit = os.getenv("CTRA_TTS_PIPER_MODEL_DIR")
    if explicit:
        return Path(explicit).expanduser()
    data_dir = Path(os.getenv("CTRA_DATA_DIR", "./data") or "./data").expanduser()
    return data_dir / "models" / "piper"


def voice_urls(voice: str) -> tuple[list[str], str]:
    match = VOICE_RE.match(voice)
    if not match:
        raise ValueError(
            f"invalid Piper voice '{voice}', expected a name like de_DE-thorsten-high"
        )
    locale = match.group("locale")
    language = locale.split("_", 1)[0]
    speaker = match.group("speaker")
    quality = match.group("quality")
    base = f"{BASE_URL}/{language}/{locale}/{speaker}/{quality}/{voice}"
    return [f"{base}.onnx", f"{base}.onnx.json"], match.group("locale")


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
                if percent >= step + 10:
                    step = percent - percent % 10
                    print(
                        f"  {percent:3d}%  {done / 1024**2:7.1f} / "
                        f"{total / 1024**2:.1f} MB"
                    )


def already_installed(target: Path, voice: str) -> bool:
    return (target / f"{voice}.onnx").is_file() and (
        target / f"{voice}.onnx.json"
    ).is_file()


def fetch(voice: str, target: Path) -> int:
    try:
        urls, locale = voice_urls(voice)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    if already_installed(target, voice):
        print(f"Piper voice {voice} already installed at {target}")
        return 0
    target.mkdir(parents=True, exist_ok=True)
    free = shutil.disk_usage(target).free
    if free < 300 * 1024**2:
        print(
            f"Not enough free disk space in {target}: "
            f"{free / 1024**3:.1f} GB free, need ~0.3 GB",
            file=sys.stderr,
        )
        return 1
    print(f"Downloading Piper voice {voice} ({locale}) to {target}")
    for url in urls:
        name = url.rsplit("/", 1)[-1]
        destination = target / name
        temporary = target / f".{name}.part"
        try:
            download(url, temporary)
            temporary.replace(destination)
        except OSError as exc:
            temporary.unlink(missing_ok=True)
            print(f"Download failed for {url}: {exc}", file=sys.stderr)
            return 1
    print(f"Installed Piper voice {voice} at {target}")
    print("Set CTRA_TTS_ENGINE=piper (or let auto find it on Linux) to use it.")
    return 0


def main() -> int:
    voices = sys.argv[1:] or [DEFAULT_VOICE]
    target = target_dir()
    for voice in voices:
        code = fetch(voice, target)
        if code:
            return code
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
