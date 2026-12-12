from __future__ import annotations

import numpy as np


def pcm_tone(ms: int, amplitude: float = 0.2, sample_rate: int = 16_000, freq: int = 220) -> bytes:
    """Mono 16-bit little-endian tone, useful for driving the segmenter."""
    samples = int(sample_rate * ms / 1000)
    t = np.arange(samples, dtype=np.float32) / sample_rate
    wave = np.sin(2 * np.pi * freq * t) * amplitude * 32767
    return wave.astype(np.int16).tobytes()


def pcm_silence(ms: int, sample_rate: int = 16_000) -> bytes:
    return np.zeros(int(sample_rate * ms / 1000), dtype=np.int16).tobytes()
