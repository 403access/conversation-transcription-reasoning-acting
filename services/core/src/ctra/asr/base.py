from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

import numpy as np


@dataclass(slots=True)
class Transcript:
    text: str
    language: str | None = None


class Transcriber(Protocol):
    engine: str
    model: str

    async def transcribe(
        self, pcm: np.ndarray, sample_rate: int, language: str | None
    ) -> Transcript: ...

    async def close(self) -> None: ...
