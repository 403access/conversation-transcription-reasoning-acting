"""Speech-to-text engines."""

from __future__ import annotations

from ctra.asr.base import Transcriber
from ctra.asr.mock import MockTranscriber

__all__ = ["Transcriber", "MockTranscriber"]
