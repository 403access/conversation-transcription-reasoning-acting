"""Replay recorded session audio through several ASR models.

Benchmarks deliberately reuse the live segmenter. That keeps the comparison
honest: each model sees the same utterance boundaries, sample rate and language
that a live session would give it, and per-utterance latency is measured with the
same wall-clock boundary as the runtime.
"""

from __future__ import annotations

import asyncio
import math
import re
import time
from collections.abc import AsyncIterator, Iterator, Sequence
from pathlib import Path
from typing import Any

import numpy as np

from ctra.asr.base import Transcriber
from ctra.asr.catalog import (
    APPLE_SPEECH_ENGINE,
    APPLE_SPEECH_MODEL,
    COHERE_ENGINE,
    COHERE_MODEL,
    SHERPA_ENGINE,
    SHERPA_MODEL,
    VOSK_ENGINE,
    VOSK_MODEL,
    WHISPER_ENGINE,
)
from ctra.audio.segmenter import EnergySegmenter, Segment
from ctra.engines import EngineStatus, fallback_transcriber, make_transcriber
from ctra.recordings import SAMPLE_RATE, duration_ms

READ_BYTES = 1024 * 1024
_WORD_RE = re.compile(r"\w+", re.UNICODE)


def words(text: str) -> list[str]:
    return _WORD_RE.findall(text.casefold())


def word_error_rate(reference: str, hypothesis: str) -> float | None:
    """Word-level Levenshtein WER, using two rows so memory stays linear."""
    ref = words(reference)
    hyp = words(hypothesis)
    if not ref:
        return None
    previous = list(range(len(hyp) + 1))
    for row, ref_word in enumerate(ref, start=1):
        current = [row]
        for column, hyp_word in enumerate(hyp, start=1):
            current.append(
                min(
                    current[column - 1] + 1,
                    previous[column] + 1,
                    previous[column - 1] + (ref_word != hyp_word),
                )
            )
        previous = current
    return previous[-1] / len(ref)


def percentile(values: Sequence[int | float], percent: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(float(value) for value in values)
    index = max(0, math.ceil(percent / 100 * len(ordered)) - 1)
    return ordered[min(index, len(ordered) - 1)]


def iter_segments(
    path: Path,
    *,
    limit_bytes: int,
    sample_rate: int = SAMPLE_RATE,
    threshold: float,
    silence_ms: int,
    max_utterance_ms: int,
) -> Iterator[Segment]:
    """Stream a recording through a fresh segmenter, stopping at limit_bytes."""
    segmenter = EnergySegmenter(
        sample_rate=sample_rate,
        threshold=threshold,
        silence_ms=silence_ms,
        max_utterance_ms=max_utterance_ms,
    )
    remaining = max(0, limit_bytes)
    carry = b""
    with path.open("rb") as handle:
        while remaining > 0:
            chunk = handle.read(min(READ_BYTES, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            data = carry + chunk
            even = len(data) - (len(data) % 2)
            carry = data[even:]
            if not even:
                continue
            yield from segmenter.push(np.frombuffer(data[:even], dtype=np.int16))
    flushed = segmenter.flush()
    if flushed is not None:
        yield flushed


def count_segments(
    path: Path,
    *,
    limit_bytes: int,
    sample_rate: int = SAMPLE_RATE,
    threshold: float,
    silence_ms: int,
    max_utterance_ms: int,
) -> int:
    return sum(
        1
        for _ in iter_segments(
            path,
            limit_bytes=limit_bytes,
            sample_rate=sample_rate,
            threshold=threshold,
            silence_ms=silence_ms,
            max_utterance_ms=max_utterance_ms,
        )
    )


def benchmark_transcriber(engines: EngineStatus, requested_model: str) -> Transcriber:
    if requested_model == "mock" or engines.asr_engine == "mock":
        return fallback_transcriber()
    if requested_model == SHERPA_MODEL:
        if SHERPA_ENGINE not in engines.asr_available or engines.asr_model_dir is None:
            return fallback_transcriber()
        return make_transcriber(
            SHERPA_ENGINE,
            SHERPA_MODEL,
            model_dir=engines.asr_model_dir,
            num_threads=engines.asr_num_threads,
        )
    if requested_model == VOSK_MODEL:
        if VOSK_ENGINE not in engines.asr_available or engines.asr_vosk_dir is None:
            return fallback_transcriber()
        return make_transcriber(
            VOSK_ENGINE,
            VOSK_MODEL,
            vosk_dir=engines.asr_vosk_dir,
        )
    if requested_model == COHERE_MODEL:
        if COHERE_ENGINE not in engines.asr_available or engines.asr_cohere_dir is None:
            return fallback_transcriber()
        return make_transcriber(
            COHERE_ENGINE,
            COHERE_MODEL,
            model_dir=engines.asr_cohere_dir,
            num_threads=engines.asr_num_threads,
        )
    if requested_model == APPLE_SPEECH_MODEL:
        if APPLE_SPEECH_ENGINE not in engines.asr_available or engines.asr_apple_bin is None:
            return fallback_transcriber()
        return make_transcriber(
            APPLE_SPEECH_ENGINE,
            "en-US",
            apple_bin=engines.asr_apple_bin,
        )
    if WHISPER_ENGINE in engines.asr_available:
        return make_transcriber(WHISPER_ENGINE, requested_model)
    return fallback_transcriber()


def _summarise(
    requested_model: str,
    transcriber: Transcriber,
    *,
    segments: Sequence[dict[str, Any]],
    elapsed_ms: int,
    recording_ms: int,
    reference: str | None,
    language: str | None,
    error: str | None,
) -> dict[str, Any]:
    latencies = [int(segment["latency_ms"]) for segment in segments]
    speech_ms = sum(int(segment["end_ms"]) - int(segment["start_ms"]) for segment in segments)
    transcript = " ".join(str(segment["text"]) for segment in segments if segment["text"]).strip()
    detected = sorted({str(segment["language"]) for segment in segments if segment.get("language")})
    total_ms = sum(latencies)
    result: dict[str, Any] = {
        "requested_model": requested_model,
        "engine": transcriber.engine,
        "model": transcriber.model,
        "segments": len(segments),
        "speech_ms": speech_ms,
        "recording_ms": recording_ms,
        "total_ms": total_ms,
        "elapsed_ms": elapsed_ms,
        "avg_ms": round(total_ms / len(latencies), 1) if latencies else 0.0,
        "p50_ms": round(percentile(latencies, 50), 1),
        "p95_ms": round(percentile(latencies, 95), 1),
        "min_ms": min(latencies) if latencies else 0,
        "max_ms": max(latencies) if latencies else 0,
        "realtime_factor": round(speech_ms / total_ms, 2) if total_ms else None,
        "chars": len(transcript),
        "words": len(words(transcript)),
        "language": language,
        "languages": detected,
        "transcript": transcript,
        "segments_detail": segments,
        "error": error,
    }
    result["wer"] = (
        round(value, 4)
        if reference and (value := word_error_rate(reference, transcript)) is not None
        else None
    )
    return result


async def run_benchmark(
    path: Path,
    *,
    models: Sequence[str],
    engines: EngineStatus,
    language: str | None,
    reference: str | None,
    limit_bytes: int,
    vad_threshold: float,
    silence_ms: int,
    max_utterance_ms: int,
    sample_rate: int = SAMPLE_RATE,
    transcribers: dict[str, Transcriber] | None = None,
) -> AsyncIterator[dict[str, Any]]:
    """Yield benchmark progress events and one final completed record.

    Pass ``transcribers`` to reuse already-loaded models across recordings, as
    the fixture evaluation does. Callers that provide them own their lifetime;
    otherwise each model is created and closed for this run.
    """
    recording_ms = duration_ms(limit_bytes)
    total_segments = await asyncio.to_thread(
        count_segments,
        path,
        limit_bytes=limit_bytes,
        sample_rate=sample_rate,
        threshold=vad_threshold,
        silence_ms=silence_ms,
        max_utterance_ms=max_utterance_ms,
    )
    yield {
        "type": "start",
        "models": list(models),
        "segments": total_segments,
        "recording_ms": recording_ms,
        "language": language,
        "reference": bool(reference),
    }

    results: list[dict[str, Any]] = []
    for model in models:
        owned = transcribers is None
        transcriber = benchmark_transcriber(engines, model) if owned else transcribers[model]
        yield {
            "type": "model.start",
            "model": model,
            "engine": transcriber.engine,
            "effective_model": transcriber.model,
        }
        started = time.perf_counter()
        segments: list[dict[str, Any]] = []
        error: str | None = None
        try:
            for index, segment in enumerate(
                iter_segments(
                    path,
                    limit_bytes=limit_bytes,
                    sample_rate=sample_rate,
                    threshold=vad_threshold,
                    silence_ms=silence_ms,
                    max_utterance_ms=max_utterance_ms,
                ),
                start=1,
            ):
                segment_started = time.perf_counter()
                try:
                    transcript = await transcriber.transcribe(segment.pcm, sample_rate, language)
                except Exception as exc:  # noqa: BLE001 - reported per model
                    error = str(exc) or exc.__class__.__name__
                    break
                latency = int((time.perf_counter() - segment_started) * 1000)
                entry = {
                    "index": index,
                    "start_ms": segment.start_ms,
                    "end_ms": segment.end_ms,
                    "text": transcript.text.strip(),
                    "language": transcript.language,
                    "latency_ms": latency,
                }
                segments.append(entry)
                yield {
                    "type": "progress",
                    "model": model,
                    "segments": total_segments,
                    **entry,
                }
        except Exception as exc:  # noqa: BLE001 - file or segmenter failure
            error = str(exc) or exc.__class__.__name__
        finally:
            if owned:
                await transcriber.close()

        elapsed_ms = int((time.perf_counter() - started) * 1000)
        result = _summarise(
            model,
            transcriber,
            segments=segments,
            elapsed_ms=elapsed_ms,
            recording_ms=recording_ms,
            reference=reference,
            language=language,
            error=error,
        )
        results.append(result)
        yield {"type": "model.done", "result": result}

    yield {
        "type": "done",
        "benchmark": {
            "models": list(models),
            "language": language,
            "reference": reference,
            "recording_ms": recording_ms,
            "segments": total_segments,
            "results": results,
        },
    }
