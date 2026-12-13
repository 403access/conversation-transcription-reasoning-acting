"""Session audio recordings: append-only PCM, WAV playback and metadata.

The browser streams mono int16 PCM at 16 kHz. We persist those exact bytes
before segmentation so a recording can be replayed or benchmarked later without
depending on the transcript or the ASR engine that produced it.
"""

from __future__ import annotations

import re
import struct
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np

SAMPLE_RATE = 16_000
CHANNELS = 1
BITS_PER_SAMPLE = 16
BYTES_PER_SAMPLE = CHANNELS * BITS_PER_SAMPLE // 8
HEADER_SIZE = 44
MIME = "audio/wav"

PEAKS_DEFAULT = 800
PEAKS_MIN = 32
PEAKS_MAX = 2_048
CLIP_MAX_MS = 15_000
_INT16_SCALE = 32_768.0

_RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")


def recording_dir(data_dir: Path) -> Path:
    return data_dir / "recordings"


def recording_path(data_dir: Path, session_id: str) -> Path:
    return recording_dir(data_dir) / f"{session_id}.pcm"


def recording_size(path: Path) -> int:
    try:
        return max(0, path.stat().st_size)
    except OSError:
        return 0


def duration_ms(size_bytes: int) -> int:
    if size_bytes <= 0:
        return 0
    return round(size_bytes / (SAMPLE_RATE * BYTES_PER_SAMPLE) * 1000)


def pcm_byte_offset(ms: int) -> int:
    """Convert a timeline position into a sample-aligned PCM byte offset."""
    samples = max(0, round(ms * SAMPLE_RATE / 1000))
    return samples * BYTES_PER_SAMPLE


def read_pcm_range(path: Path, start_byte: int, end_byte: int) -> bytes:
    """Read a clamped, sample-aligned PCM slice from a recording."""
    available = recording_size(path)
    start = max(0, start_byte)
    start -= start % BYTES_PER_SAMPLE
    end = min(available, max(start, end_byte))
    end -= end % BYTES_PER_SAMPLE
    if end <= start:
        return b""
    with path.open("rb") as handle:
        handle.seek(start)
        return handle.read(end - start)


def recording_info(
    data_dir: Path,
    session_id: str,
    *,
    size_bytes: int | None = None,
) -> dict[str, Any]:
    """Metadata for the dashboard and benchmarks, derived from the PCM file."""
    path = recording_path(data_dir, session_id)
    size = recording_size(path) if size_bytes is None else max(0, size_bytes)
    return {
        "available": size > 0,
        "url": f"/api/sessions/{session_id}/audio",
        "size_bytes": size,
        "duration_ms": duration_ms(size),
        "sample_rate": SAMPLE_RATE,
        "channels": CHANNELS,
        "bits_per_sample": BITS_PER_SAMPLE,
        "mime": MIME,
    }


def waveform_peaks(path: Path, buckets: int) -> list[float]:
    """Downsample the PCM recording into normalized peak amplitudes.

    Each bucket keeps the largest absolute sample of its slice, so pauses stay
    near zero while speech fills the wave. The result has one value per bucket
    in ``0..1`` and can be drawn directly in the dashboard.
    """
    count = max(PEAKS_MIN, min(PEAKS_MAX, buckets))
    samples = recording_size(path) // BYTES_PER_SAMPLE
    if samples <= 0:
        return []
    try:
        pcm = np.memmap(path, dtype="<i2", mode="r", shape=(samples,))
    except (OSError, ValueError):
        return []
    count = min(count, samples)
    try:
        edges = np.linspace(0, samples, count + 1, dtype=np.int64)
        peaks: list[float] = []
        for index in range(count):
            start = int(edges[index])
            end = int(edges[index + 1])
            peak = float(np.abs(pcm[start:end]).max()) if end > start else 0.0
            peaks.append(round(peak / _INT16_SCALE, 3))
        return peaks
    finally:
        del pcm


def remove_recording(data_dir: Path, session_id: str) -> None:
    path = recording_path(data_dir, session_id)
    try:
        path.unlink()
    except FileNotFoundError:
        return
    except OSError:
        return
    # Prune the directory only when it is empty; never touch the data dir.
    try:
        path.parent.rmdir()
    except OSError:
        return


class AudioRecorder:
    """Append raw PCM to a session file as soon as frames arrive."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self._handle: Any = None
        self._size_bytes = 0

    @property
    def size_bytes(self) -> int:
        return self._size_bytes

    def write(self, data: bytes) -> None:
        if not data:
            return
        if self._handle is None:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self._handle = self.path.open("ab", buffering=0)
        self._handle.write(data)
        self._size_bytes += len(data)

    def close(self) -> None:
        if self._handle is None:
            return
        try:
            self._handle.flush()
        finally:
            self._handle.close()
            self._handle = None


def wav_header(pcm_size: int) -> bytes:
    byte_rate = SAMPLE_RATE * BYTES_PER_SAMPLE
    block_align = BYTES_PER_SAMPLE
    return struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        36 + pcm_size,
        b"WAVE",
        b"fmt ",
        16,
        1,
        CHANNELS,
        SAMPLE_RATE,
        byte_rate,
        block_align,
        BITS_PER_SAMPLE,
        b"data",
        pcm_size,
    )


def parse_range(header: str, total: int) -> tuple[int, int]:
    """Parse a single byte range. Raises ValueError when it cannot be served."""
    match = _RANGE_RE.match(header.strip())
    if match is None:
        raise ValueError("unsupported range")
    start_raw, end_raw = match.groups()
    if not start_raw and not end_raw:
        raise ValueError("empty range")
    if not start_raw:
        suffix = int(end_raw)
        if suffix <= 0:
            raise ValueError("invalid suffix range")
        start = max(0, total - suffix)
        end = total - 1
    else:
        start = int(start_raw)
        end = int(end_raw) if end_raw else total - 1
    if start >= total or start < 0 or end < start:
        raise ValueError("range outside resource")
    return start, min(end, total - 1)


def iter_wav_bytes(path: Path, pcm_size: int, start: int, end: int) -> Iterator[bytes]:
    """Yield the requested virtual WAV byte range without building it in memory."""
    total = HEADER_SIZE + pcm_size
    if start < 0 or end < start or end >= total:
        return

    header = wav_header(pcm_size)
    if start < HEADER_SIZE:
        yield header[start : min(end + 1, HEADER_SIZE)]

    data_start = max(start, HEADER_SIZE)
    data_end = min(end + 1, HEADER_SIZE + pcm_size)
    if data_end <= data_start:
        return

    offset = data_start - HEADER_SIZE
    remaining = data_end - data_start
    with path.open("rb") as handle:
        handle.seek(offset)
        while remaining > 0:
            chunk = handle.read(min(256 * 1024, remaining))
            if not chunk:
                return
            remaining -= len(chunk)
            yield chunk
