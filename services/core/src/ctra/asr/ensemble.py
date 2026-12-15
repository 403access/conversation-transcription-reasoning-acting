"""Parallel multi-model ensemble transcriber with weighted fusion."""

from __future__ import annotations

import asyncio
import logging
import time

import numpy as np

from ctra.asr.base import Transcriber, Transcript
from ctra.asr.fusion import FusionCandidate, fuse_candidates, model_weight

log = logging.getLogger(__name__)


class EnsembleTranscriber:
    engine = "ensemble"

    def __init__(
        self,
        members: list[tuple[str, Transcriber]],
        *,
        timeout_s: float = 30.0,
        weights: dict[str, float] | None = None,
    ) -> None:
        if not members:
            raise ValueError("ensemble requires at least one model")
        self.members = members
        self.timeout_s = max(0.1, float(timeout_s))
        self.weights = weights or {}
        self.model = "+".join(model for model, _ in members)
        self.primary_model = members[0][0]

    def _weight(self, model: str, language: str | None = None) -> float:
        if model in self.weights:
            return float(self.weights[model])
        return float(model_weight(model, language))

    async def transcribe(
        self, pcm: np.ndarray, sample_rate: int, language: str | None
    ) -> Transcript:
        async def run(
            model: str, transcriber: Transcriber
        ) -> tuple[FusionCandidate, Transcript | None]:
            started = time.perf_counter()
            try:
                result = await asyncio.wait_for(
                    transcriber.transcribe(pcm, sample_rate, language),
                    timeout=self.timeout_s,
                )
                latency = int((time.perf_counter() - started) * 1000)
                return (
                    FusionCandidate(
                        model,
                        result.text,
                        weight=self._weight(model),
                        latency_ms=latency,
                    ),
                    result,
                )
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001 - isolate candidate failures
                latency = int((time.perf_counter() - started) * 1000)
                detail = str(exc) or exc.__class__.__name__
                log.warning("ensemble candidate %s failed: %s", model, detail)
                return (
                    FusionCandidate(
                        model,
                        "",
                        weight=self._weight(model),
                        error=detail,
                        latency_ms=latency,
                    ),
                    None,
                )

        outcomes = await asyncio.gather(
            *(run(model, transcriber) for model, transcriber in self.members)
        )
        candidates = [candidate for candidate, _ in outcomes]
        transcripts = {candidate.model: result for candidate, result in outcomes}
        primary = transcripts.get(self.primary_model)
        if primary is None and not any(result is not None for result in transcripts.values()):
            raise RuntimeError(
                f"all ensemble candidates failed: {candidates[0].error or 'unknown error'}"
            )
        language = (
            next(
                (result.language for result in transcripts.values() if result and result.language),
                None,
            )
            or language
        )
        weighted_candidates = [
            FusionCandidate(
                candidate.model,
                candidate.text,
                weight=self._weight(candidate.model, language),
                error=candidate.error,
                latency_ms=candidate.latency_ms,
            )
            for candidate in candidates
        ]
        fused = fuse_candidates(weighted_candidates, primary_model=self.primary_model)
        words = primary.words if primary and fused.primary_agreement else ()
        return Transcript(
            text=fused.text,
            language=language,
            words=words,
            candidates=fused.candidates,
            fusion="rover",
        )

    async def close(self) -> None:
        for _, transcriber in self.members:
            try:
                await transcriber.close()
            except Exception:  # noqa: BLE001
                log.exception("ensemble candidate close failed")
