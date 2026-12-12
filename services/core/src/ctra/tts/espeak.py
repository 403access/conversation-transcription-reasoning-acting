from __future__ import annotations

import asyncio
import shutil
import subprocess
import tempfile
from pathlib import Path

from ctra.tts.base import Speech, Voice, wav_duration_ms


def binary() -> str | None:
    return shutil.which("espeak-ng") or shutil.which("espeak")


def available() -> bool:
    return binary() is not None


def list_voices() -> list[Voice]:
    executable = binary()
    if executable is None:
        return []
    try:
        completed = subprocess.run(
            [executable, "--voices"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return []
    return parse_voices(completed.stdout)


def parse_voices(output: str) -> list[Voice]:
    """Parse the `espeak-ng --voices` table into picker entries.

    Columns are priority, language code, age/gender, display name and voice
    file. The display name is accepted by `espeak-ng -v`, so the dashboard can
    send it back verbatim; the language code is used for the default voice.
    """
    voices: list[Voice] = []
    seen: set[tuple[str, str | None]] = set()
    for line in output.splitlines():
        parts = line.split()
        if len(parts) < 5 or not parts[0].isdigit():
            continue
        language = parts[1]
        name = parts[3]
        key = (name, language)
        if key in seen:
            continue
        seen.add(key)
        voices.append(Voice(name=name, language=language))
    return voices


class EspeakSpeechSynthesizer:
    """Linux/BSD adapter around `espeak-ng` (or `espeak`)."""

    engine = "espeak"
    model = "espeak"

    def __init__(self, voices: list[Voice] | None = None) -> None:
        self.voices = voices if voices is not None else list_voices()

    async def synthesize(
        self,
        text: str,
        *,
        language: str | None = None,
        voice: str | None = None,
    ) -> Speech:
        clean = " ".join(text.split()).strip()
        if not clean:
            raise ValueError("Cannot synthesize empty text")
        executable = binary()
        if executable is None:
            raise RuntimeError("espeak-ng is not installed")

        resolved = voice or language
        with tempfile.TemporaryDirectory(prefix="ctra-tts-") as tmp:
            output = Path(tmp) / "speech.wav"
            command = [executable, "-w", str(output)]
            if resolved:
                command += ["-v", resolved]
            command += ["--", clean]
            process = await asyncio.create_subprocess_exec(
                *command,
                stdout=asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.PIPE,
            )
            try:
                _, stderr = await asyncio.wait_for(process.communicate(), timeout=20)
            except TimeoutError:
                process.kill()
                await process.wait()
                raise RuntimeError("espeak timed out") from None
            except asyncio.CancelledError:
                process.kill()
                await process.wait()
                raise
            if process.returncode != 0:
                detail = stderr.decode("utf-8", "replace").strip() or "unknown error"
                raise RuntimeError(f"espeak failed: {detail}")
            audio = output.read_bytes()

        if not audio.startswith(b"RIFF"):
            raise RuntimeError("espeak did not produce a WAV file")

        return Speech(
            audio=audio,
            engine=self.engine,
            model=self.model,
            voice=resolved,
            duration_ms=wav_duration_ms(audio),
        )

    async def close(self) -> None:
        return None
