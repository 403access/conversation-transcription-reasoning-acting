"""Fixture-driven ASR accuracy harness (TRA-3).

A fixture is a short, public-domain film scene with a human-written subtitle
track. The subtitles are the reference transcript, so the harness measures
accuracy against text nobody generated with a speech model.

Each fixture replays through the production segmenter and every requested
model, so the numbers describe the same utterance boundaries a live session
would see. Results carry WER, p50/p95 latency, realtime factor and the raw
transcript for inspection.
"""

from __future__ import annotations

import contextlib
import html
import json
import os
import platform
import re
import tempfile
import wave
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

from ctra.benchmark import benchmark_transcriber, percentile, run_benchmark, words
from ctra.engines import EngineStatus
from ctra.recordings import BYTES_PER_SAMPLE, CHANNELS, SAMPLE_RATE

FIXTURES_DIR = Path(__file__).resolve().parents[2] / "fixtures" / "asr"
MANIFEST_NAME = "manifest.json"
PROFILES = ("clean", "accented", "noisy")


class FixtureError(RuntimeError):
    """A fixture is missing, malformed or not in the canonical PCM shape."""


_TIMING_RE = re.compile(
    r"(?P<sh>\d{2}):(?P<sm>\d{2}):(?P<ss>\d{2})[.,](?P<sms>\d{3})\s*-->\s*"
    r"(?P<eh>\d{2}):(?P<em>\d{2}):(?P<es>\d{2})[.,](?P<ems>\d{3})"
)
_TAG_RE = re.compile(r"<[^>]+>")
_SOUND_RE = re.compile(r"\[[^\]]*\]|\([^)]*\)|\{[^}]*\}")
_SPEAKER_RE = re.compile(r"^(?:-\s*)?[A-Z][A-Z0-9 .']{1,24}:\s*")
_BOILERPLATE = (
    "go to video settings",
    "choose subtitle language",
    "subtitles by",
    "subscribe",
)


@dataclass(slots=True)
class Cue:
    start: float
    end: float
    text: str


def _seconds(hours: str, minutes: str, seconds: str, millis: str) -> float:
    return int(hours) * 3600 + int(minutes) * 60 + int(seconds) + int(millis) / 1000


def clean_caption_text(text: str) -> str:
    """Turn a subtitle line into spoken words: drop markup, cues and labels."""
    value = _TAG_RE.sub("", text)
    value = html.unescape(value)
    value = _SOUND_RE.sub(" ", value)
    value = value.replace("♪", " ")
    value = re.sub(r"\s+", " ", value).strip()
    value = value.lstrip("-–— ").strip()
    value = _SPEAKER_RE.sub("", value)
    lowered = value.casefold()
    if any(marker in lowered for marker in _BOILERPLATE):
        return ""
    return value.strip()


def parse_vtt(path: Path) -> list[Cue]:
    """Parse a WebVTT subtitle file into timed cues with cleaned text."""
    cues: list[Cue] = []
    block: list[str] = []
    lines = path.read_text(encoding="utf-8").splitlines()

    def flush() -> None:
        if not block:
            return
        timing = next((index for index, line in enumerate(block) if _TIMING_RE.search(line)), None)
        if timing is None:
            block.clear()
            return
        match = _TIMING_RE.search(block[timing])
        assert match is not None
        parts = match.groupdict()
        text = clean_caption_text(" ".join(block[timing + 1 :]))
        if text:
            cues.append(
                Cue(
                    start=_seconds(parts["sh"], parts["sm"], parts["ss"], parts["sms"]),
                    end=_seconds(parts["eh"], parts["em"], parts["es"], parts["ems"]),
                    text=text,
                )
            )
        block.clear()

    for line in [*lines, ""]:
        if line.strip():
            block.append(line.rstrip("\n"))
        else:
            flush()
    return cues


def reference_from_cues(cues: Sequence[Cue], start: float, end: float) -> str:
    """Join every cue inside [start, end] into one reference transcript."""
    texts = [cue.text for cue in cues if cue.start >= start - 0.05 and cue.end <= end + 0.05]
    return re.sub(r"\s+", " ", " ".join(texts)).strip()


def normalise_pcm(pcm: bytes, target_p90: float = 0.05, ceiling: float = 0.89) -> bytes:
    """Lift film audio to microphone-like levels so the energy VAD behaves.

    A mastered film mix arrives far quieter than a close microphone: its speech
    frames sit just above the production VAD threshold, so music fills count as
    speech and utterances never close. Scaling the whole window to a target
    speech level keeps the threshold semantics identical to a live session.
    """
    samples = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0
    if samples.size == 0:
        return pcm
    frame = 320  # 20 ms at 16 kHz
    usable = samples[: samples.size - samples.size % frame].reshape(-1, frame)
    if usable.size == 0:
        return pcm
    rms = np.sqrt((usable**2).mean(axis=1))
    reference = float(np.percentile(rms, 90))
    peak = float(np.abs(samples).max())
    if reference <= 1e-6 or peak <= 1e-6:
        return pcm
    gain = min(target_p90 / reference, ceiling / peak)
    scaled = np.clip(samples * gain, -1.0, 1.0)
    return (scaled * 32767).astype(np.int16).tobytes()


@dataclass(slots=True)
class Fixture:
    id: str
    profile: str
    language: str | None
    audio: Path
    reference_file: Path
    thumbnail: Path | None = None
    source: dict[str, Any] = field(default_factory=dict)
    content: dict[str, Any] = field(default_factory=dict)
    start: float | None = None
    end: float | None = None
    vad_threshold: float | None = None
    notes: str = ""

    @property
    def duration_s(self) -> float | None:
        if self.start is None or self.end is None:
            return None
        return round(self.end - self.start, 2)

    @property
    def reference(self) -> str:
        try:
            return self.reference_file.read_text(encoding="utf-8").strip()
        except FileNotFoundError as exc:
            raise FixtureError(
                f"missing reference transcript for '{self.id}' at {self.reference_file} "
                "(run `make fixtures-asr` to fetch the sources)"
            ) from exc


def load_manifest(path: Path = FIXTURES_DIR / MANIFEST_NAME) -> list[Fixture]:
    """Read a manifest and resolve every fixture against its directory."""
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise FixtureError(f"no ASR fixture manifest at {path}") from exc
    except json.JSONDecodeError as exc:
        raise FixtureError(f"invalid fixture manifest at {path}: {exc}") from exc

    entries = raw.get("fixtures")
    if not isinstance(entries, list) or not entries:
        raise FixtureError(f"{path} has no fixtures")

    base = path.parent
    fixtures: list[Fixture] = []
    seen: set[str] = set()
    for entry in entries:
        fixture_id = str(entry.get("id") or "").strip()
        if not fixture_id:
            raise FixtureError(f"{path}: fixture without an id")
        if fixture_id in seen:
            raise FixtureError(f"{path}: duplicate fixture id '{fixture_id}'")
        seen.add(fixture_id)

        profile = str(entry.get("profile") or "").strip()
        if profile not in PROFILES:
            raise FixtureError(
                f"{path}: fixture '{fixture_id}' has profile '{profile}', "
                f"expected one of {', '.join(PROFILES)}"
            )

        audio = base / str(entry.get("audio") or f"{fixture_id}.wav")
        reference_file = base / str(entry.get("reference") or f"{fixture_id}.txt")
        thumbnail = base / str(entry.get("thumbnail") or f"thumbnails/{fixture_id}.jpg")

        fixtures.append(
            Fixture(
                id=fixture_id,
                profile=profile,
                language=entry.get("language") or None,
                audio=audio,
                reference_file=reference_file,
                thumbnail=thumbnail,
                source=entry.get("source") or {},
                content=entry.get("content") or {},
                start=entry.get("start"),
                end=entry.get("end"),
                vad_threshold=(
                    float(entry["vad_threshold"])
                    if entry.get("vad_threshold") is not None
                    else None
                ),
                notes=str(entry.get("notes") or ""),
            )
        )
    return fixtures


def read_wav_pcm(path: Path) -> bytes:
    """Return the raw frames of a canonical 16 kHz mono int16 WAV."""
    try:
        with wave.open(str(path), "rb") as handle:
            channels = handle.getnchannels()
            width = handle.getsampwidth()
            rate = handle.getframerate()
            frames = handle.readframes(handle.getnframes())
    except wave.Error as exc:
        raise FixtureError(f"{path} is not a readable WAV file: {exc}") from exc
    except FileNotFoundError as exc:
        raise FixtureError(
            f"missing fixture audio at {path} (run `make fixtures-all` to fetch it)"
        ) from exc
    if channels != CHANNELS or width != BYTES_PER_SAMPLE or rate != SAMPLE_RATE:
        raise FixtureError(
            f"{path} must be {SAMPLE_RATE} Hz mono {BYTES_PER_SAMPLE * 8}-bit PCM "
            f"(got {rate} Hz, {channels} channel(s), {width * 8}-bit)"
        )
    return frames


def write_wav(path: Path, pcm: bytes, *, rate: int = SAMPLE_RATE) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(CHANNELS)
        handle.setsampwidth(BYTES_PER_SAMPLE)
        handle.setframerate(rate)
        handle.writeframes(pcm)


async def iter_evaluate(
    fixtures: Sequence[Fixture],
    *,
    models: Sequence[str],
    engines: EngineStatus,
    vad_threshold: float = 0.012,
    silence_ms: int = 650,
    max_utterance_ms: int = 15_000,
) -> AsyncIterator[dict[str, Any]]:
    """Yield one event per fixture, then the completed result."""
    total = len(fixtures)
    yield {
        "type": "start",
        "models": list(models),
        "fixtures": [fixture_meta(fixture) for fixture in fixtures],
    }

    rows: list[dict[str, Any]] = []
    # Load every model once and warm it up before timing, so the first
    # utterance of a clip does not report the model load as decode latency.
    transcribers = {model: benchmark_transcriber(engines, model) for model in models}
    silence = np.zeros(SAMPLE_RATE, dtype=np.int16)
    try:
        for transcriber in transcribers.values():
            # Warmup failures surface again on the real clip with a model row.
            with contextlib.suppress(Exception):
                await transcriber.transcribe(silence, SAMPLE_RATE, None)

        for index, fixture in enumerate(fixtures, start=1):
            pcm = read_wav_pcm(fixture.audio)
            reference = fixture.reference
            # Metadata can carry a regional locale (en-GB, fr-CA) but ASR
            # engines take the base language code.
            language = fixture.language.split("-", 1)[0] if fixture.language else None
            with tempfile.TemporaryDirectory(prefix="ctra-eval-") as scratch:
                raw = Path(scratch) / "fixture.pcm"
                raw.write_bytes(pcm)
                benchmark: dict[str, Any] | None = None
                latencies: dict[str, list[float]] = {model: [] for model in models}
                async for event in run_benchmark(
                    raw,
                    models=models,
                    engines=engines,
                    language=language,
                    reference=reference,
                    limit_bytes=len(pcm),
                    vad_threshold=(
                        fixture.vad_threshold
                        if fixture.vad_threshold is not None
                        else vad_threshold
                    ),
                    silence_ms=silence_ms,
                    max_utterance_ms=max_utterance_ms,
                    transcribers=transcribers,
                ):
                    if event["type"] == "progress":
                        latencies[event["model"]].append(float(event["latency_ms"]))
                    elif event["type"] == "done":
                        benchmark = event["benchmark"]
            if benchmark is None:
                raise FixtureError(f"benchmark for '{fixture.id}' produced no result")

            fixture_rows = [
                {
                    "fixture": fixture.id,
                    "profile": fixture.profile,
                    "model": result["model"],
                    "engine": result["engine"],
                    "language": result["language"],
                    "wer": result["wer"],
                    "p50_ms": result["p50_ms"],
                    "p95_ms": result["p95_ms"],
                    "realtime_factor": result["realtime_factor"],
                    "segments": result["segments"],
                    "words": result["words"],
                    "reference_words": len(words(reference)),
                    "transcript": result["transcript"],
                    "reference": reference,
                    "error": result["error"],
                    "latencies_ms": latencies.get(result["model"], []),
                }
                for result in benchmark["results"]
            ]
            rows.extend(fixture_rows)
            yield {
                "type": "fixture",
                "fixture": fixture.id,
                "index": index,
                "total": total,
                "rows": fixture_rows,
            }
    finally:
        for transcriber in transcribers.values():
            await transcriber.close()

    yield {
        "type": "done",
        "result": {
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "host": host_info(),
            "fixtures": [fixture_meta(fixture) for fixture in fixtures],
            "models": list(models),
            "rows": rows,
            "summary": summarise(rows, models),
        },
    }


async def evaluate(
    fixtures: Sequence[Fixture],
    *,
    models: Sequence[str],
    engines: EngineStatus,
    vad_threshold: float = 0.012,
    silence_ms: int = 650,
    max_utterance_ms: int = 15_000,
) -> dict[str, Any]:
    """Replay every fixture through every model and summarise the results."""
    async for event in iter_evaluate(
        fixtures,
        models=models,
        engines=engines,
        vad_threshold=vad_threshold,
        silence_ms=silence_ms,
        max_utterance_ms=max_utterance_ms,
    ):
        if event["type"] == "done":
            return event["result"]
    raise FixtureError("evaluation produced no result")


def fixture_meta(fixture: Fixture) -> dict[str, Any]:
    reference = ""
    if fixture.reference_file.is_file():
        reference = fixture.reference_file.read_text(encoding="utf-8").strip()
    return {
        "id": fixture.id,
        "profile": fixture.profile,
        "language": fixture.language,
        "duration_s": fixture.duration_s,
        "source": fixture.source,
        "content": fixture.content,
        "notes": fixture.notes,
        "reference": reference,
        "reference_words": len(reference.split()),
        "has_audio": fixture.audio.is_file(),
        "has_thumbnail": bool(fixture.thumbnail and fixture.thumbnail.is_file()),
    }


def host_info() -> dict[str, Any]:
    return {
        "platform": platform.platform(),
        "machine": platform.machine(),
        "processor": platform.processor() or platform.machine(),
        "python": platform.python_version(),
        "cpus": os.cpu_count() or 0,
    }


def results_path(data_dir: Path) -> Path:
    """Where the dashboard reads the latest evaluation from."""
    return data_dir / "evals" / "asr.json"


def status_path(data_dir: Path) -> Path:
    """Where an external benchmark publishes its live progress."""
    return data_dir / "evals" / "asr-status.json"


def save_result(path: Path, result: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")


def save_status(path: Path, status: dict[str, Any]) -> None:
    """Write the status file atomically so pollers never read a partial JSON."""
    path.parent.mkdir(parents=True, exist_ok=True)
    scratch = path.with_name(f".{path.name}.tmp")
    scratch.write_text(
        json.dumps(status, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    os.replace(scratch, path)


def load_result(path: Path) -> dict[str, Any] | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except json.JSONDecodeError:
        return None


def summarise(rows: Sequence[dict[str, Any]], models: Sequence[str]) -> list[dict[str, Any]]:
    """Aggregate WER and latency per model, weighting WER by reference words."""
    summary: list[dict[str, Any]] = []
    for model in models:
        selected = [row for row in rows if row["model"] == model]
        if not selected:
            continue
        errors = 0.0
        reference_words = 0
        latencies: list[float] = []
        rtf: list[float] = []
        for row in selected:
            total = int(row["reference_words"])
            if row["wer"] is not None and total:
                errors += float(row["wer"]) * total
                reference_words += total
            # Pool every utterance so one slow clip cannot set the p95 alone.
            row_latencies = row.get("latencies_ms")
            if row_latencies:
                latencies.extend(float(value) for value in row_latencies)
            else:
                latencies.append(float(row["p95_ms"]))
            if row["realtime_factor"]:
                rtf.append(float(row["realtime_factor"]))
        summary.append(
            {
                "model": model,
                "engine": selected[0]["engine"],
                "fixtures": len(selected),
                "wer": round(errors / reference_words, 4) if reference_words else None,
                "p95_ms": round(percentile(latencies, 95), 1) if latencies else 0.0,
                "mean_realtime_factor": (round(sum(rtf) / len(rtf), 2) if rtf else None),
                "failures": sum(1 for row in selected if row["error"]),
            }
        )
    return summary


def format_table(summary: Sequence[dict[str, Any]]) -> str:
    header = f"{'model':<18} {'engine':<15} {'WER':>7} {'p95 ms':>8} {'RTF':>6} {'fails':>5}"
    lines = [header, "-" * len(header)]
    for row in summary:
        wer = "-" if row["wer"] is None else f"{row['wer'] * 100:.1f}%"
        rtf = "-" if row["mean_realtime_factor"] is None else f"{row['mean_realtime_factor']:.2f}"
        lines.append(
            f"{row['model']:<18} {row['engine']:<15} {wer:>7} {row['p95_ms']:>8.1f} "
            f"{rtf:>6} {row['failures']:>5}"
        )
    return "\n".join(lines)


def format_detail(rows: Sequence[dict[str, Any]]) -> str:
    lines = [f"{'fixture':<20} {'model':<18} {'WER':>7} {'p95 ms':>8} {'segments':>8}"]
    for row in rows:
        wer = "-" if row["wer"] is None else f"{row['wer'] * 100:.1f}%"
        lines.append(
            f"{row['fixture']:<20} {row['model']:<18} {wer:>7} {row['p95_ms']:>8.1f} "
            f"{row['segments']:>8}"
        )
    return "\n".join(lines)


def check_budgets(
    summary: Sequence[dict[str, Any]],
    *,
    max_wer: float | None = None,
    max_p95_ms: float | None = None,
) -> list[str]:
    """Return human-readable budget violations instead of exiting mid-run."""
    problems: list[str] = []
    for row in summary:
        if max_wer is not None and row["wer"] is not None and row["wer"] > max_wer:
            problems.append(
                f"{row['model']}: WER {row['wer'] * 100:.1f}% exceeds {max_wer * 100:.1f}%"
            )
        if max_p95_ms is not None and row["p95_ms"] > max_p95_ms:
            problems.append(
                f"{row['model']}: p95 {row['p95_ms']:.0f} ms exceeds {max_p95_ms:.0f} ms"
            )
        if row["failures"]:
            problems.append(f"{row['model']}: {row['failures']} fixture(s) failed")
    return problems


__all__ = [
    "FIXTURES_DIR",
    "Fixture",
    "FixtureError",
    "PROFILES",
    "check_budgets",
    "evaluate",
    "format_detail",
    "format_table",
    "host_info",
    "iter_evaluate",
    "load_manifest",
    "load_result",
    "normalise_pcm",
    "read_wav_pcm",
    "results_path",
    "save_result",
    "save_status",
    "status_path",
    "summarise",
    "write_wav",
]
