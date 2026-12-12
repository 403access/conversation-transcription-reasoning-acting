from __future__ import annotations

import numpy as np

from ctra.audio.segmenter import EnergySegmenter


def tone(ms: int, amplitude: float = 0.2, sample_rate: int = 16_000) -> np.ndarray:
    samples = int(sample_rate * ms / 1000)
    t = np.arange(samples, dtype=np.float32) / sample_rate
    return (np.sin(2 * np.pi * 220 * t) * amplitude * 32767).astype(np.int16)


def silence(ms: int, sample_rate: int = 16_000) -> np.ndarray:
    return np.zeros(int(sample_rate * ms / 1000), dtype=np.int16)


def test_detects_single_utterance() -> None:
    segmenter = EnergySegmenter()
    segments = segmenter.push(np.concatenate([silence(300), tone(900), silence(900)]))

    assert len(segments) == 1
    segment = segments[0]
    assert segment.duration_ms >= 700
    assert segment.start_ms <= 100
    assert segment.pcm.dtype == np.int16


def test_ignores_short_blips() -> None:
    segmenter = EnergySegmenter()
    segments = segmenter.push(np.concatenate([tone(100), silence(900)]))
    assert segments == []


def test_forced_cut_keeps_latency_bounded() -> None:
    segmenter = EnergySegmenter(max_utterance_ms=600, silence_ms=10_000)
    segments = segmenter.push(tone(1600))
    assert len(segments) >= 2
    assert all(segment.duration_ms <= 900 for segment in segments)


def test_two_utterances_with_pause() -> None:
    segmenter = EnergySegmenter()
    stream = np.concatenate([tone(500), silence(800), tone(500), silence(800)])
    segments = segmenter.push(stream)
    assert len(segments) == 2


def test_streaming_in_arbitrary_chunks() -> None:
    segmenter = EnergySegmenter()
    stream = np.concatenate([tone(600), silence(900)])
    collected = []
    for offset in range(0, stream.size, 333):
        collected.extend(segmenter.push(stream[offset : offset + 333]))
    assert len(collected) == 1


def test_flush_closes_open_utterance() -> None:
    segmenter = EnergySegmenter()
    assert segmenter.push(tone(600)) == []
    assert segmenter.speaking is True
    segment = segmenter.flush()
    assert segment is not None
    assert segment.duration_ms >= 500
    assert segmenter.speaking is False
