"""Optional Piper neural TTS adapter.

Piper is an external binary invoked as a subprocess (the engine is GPL-3.0;
keeping it out-of-process preserves CTRA's MIT core boundary).  Voices are
small ``*.onnx`` models with a matching ``*.onnx.json`` config file inside the
configured model directory, for example ``<data>/models/piper/``.
"""

from __future__ import annotations

import asyncio
import re
import shutil
import tempfile
from pathlib import Path

from ctra.tts.base import Speech, Voice, wav_duration_ms

_VOICE_LANGUAGE = re.compile(r"^(?P<lang>[a-z]{2,3})[_-](?P<region>[A-Z]{2})(?:[-_]|$)")


def binary(explicit: Path | None = None) -> Path | None:
    """Locate the Piper executable, preferring an explicit setting."""
    if explicit is not None:
        path = Path(explicit).expanduser()
        if path.is_file():
            return path
        found = shutil.which(str(path))
        return Path(found) if found else None
    found = shutil.which("piper")
    return Path(found) if found else None


def parse_voice_language(name: str) -> str | None:
    """Extract ``de_DE`` / ``en_US`` from a Piper voice name."""
    match = _VOICE_LANGUAGE.match(name)
    if not match:
        return None
    return f"{match.group('lang')}_{match.group('region')}"


def model_paths(model_dir: Path | None) -> dict[str, Path]:
    """Map voice names to their ``.onnx`` files inside ``model_dir``."""
    if model_dir is None or not Path(model_dir).is_dir():
        return {}
    root = Path(model_dir)
    paths: dict[str, Path] = {}
    for path in sorted(root.rglob("*.onnx")):
        if not path.with_name(f"{path.name}.json").is_file():
            continue
        paths.setdefault(path.stem, path)
    return dict(sorted(paths.items()))


def list_voices(model_dir: Path | None) -> list[Voice]:
    return [
        Voice(name=name, language=parse_voice_language(name))
        for name in model_paths(model_dir)
    ]


class PiperSpeechSynthesizer:
    """Run ``piper`` with stdin text and a temporary WAV output file."""

    engine = "piper"
    model = "piper"

    def __init__(
        self,
        voices: list[Voice] | None = None,
        *,
        model_dir: Path | None = None,
        binary_path: Path | None = None,
    ) -> None:
        self.model_dir = Path(model_dir).expanduser() if model_dir is not None else None
        self.binary_path = Path(binary_path).expanduser() if binary_path is not None else None
        self._paths = model_paths(self.model_dir)
        if voices is not None:
            self.voices = list(voices)
        else:
            self.voices = list_voices(self.model_dir)

    def _resolve_voice(
        self, language: str | None, voice: str | None
    ) -> tuple[str, Path]:
        if voice:
            simplified = Path(voice).name
            if simplified.endswith(".onnx"):
                simplified = simplified[: -len(".onnx")]
            if simplified in self._paths:
                return simplified, self._paths[simplified]
            location = self.model_dir or "the model directory"
            raise RuntimeError(f"Piper voice '{voice}' is not installed in {location}")
        if language:
            prefix = language.lower().replace("_", "-").split("-", 1)[0]
            matches = [
                candidate
                for candidate in sorted(self.voices, key=lambda item: item.name)
                if candidate.language
                and candidate.language.lower().replace("_", "-").startswith(prefix)
            ]
            for candidate in matches:
                path = self._paths.get(candidate.name)
                if path is not None:
                    return candidate.name, path
        if self.voices:
            for candidate in sorted(self.voices, key=lambda item: item.name):
                path = self._paths.get(candidate.name)
                if path is not None:
                    return candidate.name, path
        raise RuntimeError(
            f"No Piper voice models found in {self.model_dir or 'the model directory'}; "
            "run `make models-piper`"
        )

    @staticmethod
    def _commands(
        executable: Path, model: Path, config: Path, output: Path
    ) -> list[list[str]]:
        return [
            [
                str(executable),
                "--model",
                str(model),
                "--config",
                str(config),
                "--output_file",
                str(output),
            ],
            [
                str(executable),
                "--model",
                str(model),
                "--config",
                str(config),
                "--output-file",
                str(output),
            ],
            [str(executable), "-m", str(model), "-c", str(config), "-f", str(output)],
            [str(executable), "--model", str(model), "--output_file", str(output)],
        ]

    async def _run(
        self, executable: Path, model: Path, config: Path, output: Path, text: str
    ) -> tuple[int, str]:
        last_detail = "unknown error"
        for command in self._commands(executable, model, config, output):
            process = await asyncio.create_subprocess_exec(
                *command,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.PIPE,
            )
            try:
                _, stderr = await asyncio.wait_for(
                    process.communicate(text.encode("utf-8")), timeout=30
                )
            except TimeoutError:
                process.kill()
                await process.wait()
                raise RuntimeError("piper timed out") from None
            except asyncio.CancelledError:
                process.kill()
                await process.wait()
                raise
            detail = stderr.decode("utf-8", "replace").strip()
            if process.returncode == 0:
                return 0, detail
            last_detail = detail or f"exit code {process.returncode}"
            if output.exists():
                output.unlink()
        return 1, last_detail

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
        executable = binary(self.binary_path)
        if executable is None:
            raise RuntimeError(
                "piper is not installed or not on PATH; install Piper or set CTRA_TTS_PIPER_BIN"
            )
        resolved, model_path = self._resolve_voice(language, voice)
        config_path = model_path.with_name(f"{model_path.name}.json")
        with tempfile.TemporaryDirectory(prefix="ctra-tts-") as tmp:
            output = Path(tmp) / "speech.wav"
            code, detail = await self._run(
                executable, model_path, config_path, output, clean
            )
            if code != 0:
                raise RuntimeError(f"piper failed: {detail}")
            if not output.is_file():
                raise RuntimeError("piper did not produce a WAV file")
            audio = output.read_bytes()
        if not audio.startswith(b"RIFF"):
            raise RuntimeError("piper did not produce a WAV file")
        return Speech(
            audio=audio,
            engine=self.engine,
            model=self.model,
            voice=resolved,
            duration_ms=wav_duration_ms(audio),
        )

    async def close(self) -> None:
        return None
