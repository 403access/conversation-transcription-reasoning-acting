from __future__ import annotations

import asyncio
import logging
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from ctra.tts.base import Speech, Voice, wav_duration_ms

log = logging.getLogger(__name__)

# `say -v ?` columns: name, locale, sample sentence.
_VOICE_LINE = re.compile(
    r"^(?P<name>.+?)\s+(?P<language>[A-Za-z]{2,3}(?:[_-][A-Za-z0-9]+)?)\s*(?:#.*)?$"
)


def available() -> bool:
    return sys.platform == "darwin" and shutil.which("say") is not None


def list_voices() -> list[Voice]:
    if not available():
        return []
    try:
        completed = subprocess.run(
            ["say", "-v", "?"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:  # pragma: no cover - platform specific
        log.warning("Could not list macOS voices: %s", exc)
        return []
    return parse_voices(completed.stdout)


def parse_voices(output: str) -> list[Voice]:
    voices: list[Voice] = []
    seen: set[tuple[str, str | None]] = set()
    for line in output.splitlines():
        match = _VOICE_LINE.match(line.strip())
        if not match:
            continue
        voice = Voice(name=match.group("name").strip(), language=match.group("language"))
        key = (voice.name, voice.language)
        if key in seen:
            continue
        seen.add(key)
        voices.append(voice)
    return voices


class SaySpeechSynthesizer:
    """macOS `say` adapter. Writes a 16-bit PCM WAV into a temp directory."""

    engine = "say"
    model = "say"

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

        resolved = self._resolve_voice(language, voice)
        with tempfile.TemporaryDirectory(prefix="ctra-tts-") as tmp:
            output = Path(tmp) / "speech.wav"
            command = [
                "say",
                "-o",
                str(output),
                "--file-format=WAVE",
                "--data-format=LEI16@22050",
            ]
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
                raise RuntimeError("say timed out") from None
            except asyncio.CancelledError:
                process.kill()
                await process.wait()
                raise
            if process.returncode != 0:
                detail = stderr.decode("utf-8", "replace").strip() or "unknown error"
                raise RuntimeError(f"say failed: {detail}")
            audio = output.read_bytes()

        if not audio.startswith(b"RIFF"):
            raise RuntimeError("say did not produce a WAV file")

        return Speech(
            audio=audio,
            engine=self.engine,
            model=self.model,
            voice=resolved,
            duration_ms=wav_duration_ms(audio),
        )

    def _resolve_voice(self, language: str | None, voice: str | None) -> str | None:
        if voice:
            return voice
        if not language:
            return None
        prefix = language.lower().replace("_", "-")[:2]
        for candidate in self.voices:
            if not candidate.language:
                continue
            if candidate.language.lower().replace("_", "-").startswith(prefix):
                return candidate.name
        return None

    async def close(self) -> None:
        return None
