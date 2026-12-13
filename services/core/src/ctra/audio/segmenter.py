from __future__ import annotations

import math
import time
from dataclasses import dataclass

import numpy as np

SAMPLE_RATE = 16_000


@dataclass(slots=True)
class Segment:
    """A complete utterance pulled off the live stream."""

    pcm: np.ndarray
    start_ms: int
    end_ms: int
    closed_at: float = 0.0

    @property
    def duration_ms(self) -> int:
        return max(0, self.end_ms - self.start_ms)


class EnergySegmenter:
    """Frame-based energy VAD with pre-roll, silence hangover and forced cuts.

    The browser streams mono int16 PCM at 16 kHz. The segmenter keeps a short
    pre-roll so the first phoneme is not clipped, closes an utterance after
    `silence_ms` of quiet, and force-closes anything longer than
    `max_utterance_ms` so latency stays bounded.
    """

    def __init__(
        self,
        sample_rate: int = SAMPLE_RATE,
        frame_ms: int = 20,
        threshold: float = 0.012,
        min_speech_ms: int = 280,
        silence_ms: int = 650,
        max_utterance_ms: int = 15_000,
        preroll_ms: int = 240,
    ) -> None:
        if sample_rate <= 0:
            raise ValueError("sample_rate must be positive")
        self.sample_rate = sample_rate
        self.frame_size = max(1, int(sample_rate * frame_ms / 1000))
        self.threshold = threshold
        self.min_speech_frames = max(1, math.ceil(min_speech_ms / frame_ms))
        self.silence_frames = max(1, math.ceil(silence_ms / frame_ms))
        self.max_frames = max(1, math.ceil(max_utterance_ms / frame_ms))
        self.preroll_frames = max(0, math.ceil(preroll_ms / frame_ms))

        self._carry = np.empty(0, dtype=np.int16)
        self._preroll: list[np.ndarray] = []
        self._frames: list[np.ndarray] = []
        self._speaking = False
        self._speech_frames = 0
        self._silence_run = 0
        self._frame_cursor = 0  # index of the next frame in absolute stream time
        self._start_frame = 0

        self.last_rms = 0.0
        self.speaking = False

    @property
    def consumed_samples(self) -> int:
        return self._frame_cursor * self.frame_size

    def push(self, pcm: np.ndarray) -> list[Segment]:
        """Feed arbitrary-length int16 PCM, return zero or more finished segments."""
        if pcm.dtype != np.int16:
            pcm = pcm.astype(np.int16, copy=False)
        if pcm.size == 0:
            return []
        if self._carry.size:
            pcm = np.concatenate((self._carry, pcm))

        usable = (pcm.size // self.frame_size) * self.frame_size
        self._carry = pcm[usable:].copy()
        if usable == 0:
            return []

        segments: list[Segment] = []
        frames = pcm[:usable].reshape(-1, self.frame_size)
        for frame in frames:
            segment = self._push_frame(frame)
            if segment is not None:
                segments.append(segment)
        return segments

    def flush(self) -> Segment | None:
        """Close an in-flight utterance (used on stop / disconnect)."""
        if not self._speaking or not self._frames:
            self._reset_utterance()
            return None
        segment = self._finish()
        self._reset_utterance()
        return segment

    def _push_frame(self, frame: np.ndarray) -> Segment | None:
        rms = float(np.sqrt(np.mean((frame.astype(np.float32) / 32768.0) ** 2)))
        self.last_rms = rms
        is_speech = rms >= self.threshold
        finished: Segment | None = None

        if not self._speaking:
            if is_speech:
                self._speaking = True
                self.speaking = True
                self._frames = list(self._preroll)
                self._preroll.clear()
                self._frames.append(frame.copy())
                self._speech_frames = 1
                self._silence_run = 0
                self._start_frame = max(0, self._frame_cursor - len(self._frames) + 1)
            else:
                self._remember_preroll(frame)
                self._frame_cursor += 1
                return None
        else:
            self._frames.append(frame.copy())
            if is_speech:
                self._speech_frames += 1
                self._silence_run = 0
            else:
                self._silence_run += 1

            too_long = len(self._frames) >= self.max_frames
            quiet_enough = self._silence_run >= self.silence_frames

            if too_long or quiet_enough:
                finished = self._finish()
                self._reset_utterance()

        self._frame_cursor += 1
        return finished

    def _remember_preroll(self, frame: np.ndarray) -> None:
        if self.preroll_frames == 0:
            return
        self._preroll.append(frame.copy())
        if len(self._preroll) > self.preroll_frames:
            del self._preroll[0]

    def _finish(self) -> Segment | None:
        frames = self._frames
        if self._silence_run:
            frames = frames[: len(frames) - min(self._silence_run, len(frames))]
        if len(frames) < self.min_speech_frames:
            return None
        pcm = np.concatenate(frames)
        start_sample = self._start_frame * self.frame_size
        end_sample = start_sample + pcm.size
        return Segment(
            pcm=pcm,
            start_ms=round(start_sample * 1000 / self.sample_rate),
            end_ms=round(end_sample * 1000 / self.sample_rate),
            closed_at=time.perf_counter(),
        )

    def _reset_utterance(self) -> None:
        self._speaking = False
        self.speaking = False
        self._frames = []
        self._preroll = []
        self._speech_frames = 0
        self._silence_run = 0
