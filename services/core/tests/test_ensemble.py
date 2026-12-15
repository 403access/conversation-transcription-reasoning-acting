from __future__ import annotations

import asyncio
from pathlib import Path

import numpy as np
import pytest

from ctra.asr.base import Transcript
from ctra.asr.ensemble import EnsembleTranscriber
from ctra.asr.fusion import FusionCandidate, fuse_candidates, model_weight
from ctra.asr.pool import AsrSpec, ModelPool
from ctra.config import Settings
from ctra.engines import EngineStatus
from ctra.runtime import RuntimeHub
from ctra.schemas import SessionSettings
from ctra.store import Store


class FixedTranscriber:
    def __init__(
        self,
        model: str,
        text: str,
        *,
        delay: float = 0.0,
        error: Exception | None = None,
        language: str | None = "en",
    ) -> None:
        self.model = model
        self.engine = "faster-whisper"
        self.text = text
        self.delay = delay
        self.error = error
        self.language = language
        self.calls = 0
        self.closed = False

    async def transcribe(self, pcm, sample_rate, language):
        self.calls += 1
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.error is not None:
            raise self.error
        return Transcript(text=self.text, language=self.language)

    async def close(self) -> None:
        self.closed = True


def test_fusion_votes_across_candidates() -> None:
    result = fuse_candidates(
        [
            FusionCandidate("large-v3", "Hello world this is a test.", weight=1.0),
            FusionCandidate("medium", "Hello word this is test.", weight=0.8),
            FusionCandidate("parakeet-tdt-0.6b-v3", "Hello world this is a test", weight=0.65),
        ],
        primary_model="large-v3",
    )
    assert result.text == "Hello world this is a test."
    assert result.primary_agreement is True
    assert len(result.candidates) == 3


def test_fusion_skips_errors_and_falls_back_to_available_text() -> None:
    result = fuse_candidates(
        [
            FusionCandidate("large-v3", "", error="timeout", weight=1.0),
            FusionCandidate("small", "Only survivor", weight=0.6),
        ],
        primary_model="large-v3",
    )
    assert result.text == "Only survivor"
    assert result.primary_agreement is False
    assert result.candidates[0]["error"] == "timeout"


def test_fusion_empty_when_no_candidates() -> None:
    assert fuse_candidates([]).text == ""
    assert model_weight("large-v3") > model_weight("tiny")


@pytest.mark.asyncio
async def test_ensemble_runs_in_parallel_and_isolates_failure() -> None:
    primary = FixedTranscriber("large-v3", "hello world", delay=0.1)
    backup = FixedTranscriber("small", "hello word", delay=0.1)
    broken = FixedTranscriber("medium", "", error=RuntimeError("boom"))
    ensemble = EnsembleTranscriber(
        [
            ("large-v3", primary),
            ("small", backup),
            ("medium", broken),
        ],
        timeout_s=1.0,
    )
    started = asyncio.get_running_loop().time()
    result = await ensemble.transcribe(np.zeros(1600, dtype=np.int16), 16_000, "en")
    elapsed = asyncio.get_running_loop().time() - started
    assert elapsed < 0.18  # parallel, not summed
    assert result.text == "hello world"
    assert result.fusion == "rover"
    assert any(item["error"] == "boom" for item in result.candidates)
    assert primary.calls == 1 and backup.calls == 1


@pytest.mark.asyncio
async def test_ensemble_raises_when_all_candidates_fail() -> None:
    ensemble = EnsembleTranscriber(
        [
            ("large-v3", FixedTranscriber("large-v3", "", error=RuntimeError("a"))),
            ("small", FixedTranscriber("small", "", error=RuntimeError("b"))),
        ]
    )
    with pytest.raises(RuntimeError, match="all ensemble candidates failed"):
        await ensemble.transcribe(np.zeros(1600, dtype=np.int16), 16_000, "en")


@pytest.mark.asyncio
async def test_runtime_leases_every_ensemble_candidate(tmp_path: Path) -> None:
    created: list[FixedTranscriber] = []

    def factory(spec: AsrSpec):
        item = FixedTranscriber(spec.model, "ok")
        created.append(item)
        return item

    settings = Settings(
        data_dir=tmp_path,
        asr_engine="mock",
        llm_engine="mock",
        tts_engine="mock",
        record_audio=False,
        asr_ensemble=("tiny",),
    )
    engines = EngineStatus(
        asr_engine="faster-whisper",
        asr_model="base",
        llm_engine="mock",
        llm_model="mock",
        asr_available=("mock", "faster-whisper"),
    )
    store = Store(tmp_path / "test.db")
    pool = ModelPool(factory)
    hub = RuntimeHub(store, settings, engines, pool=pool)
    session = store.create_session(
        "ensemble",
        SessionSettings(asr_engine="auto", asr_model="small", asr_ensemble=["tiny"]).model_dump(),
    )
    runtime = await hub.get(session["id"])
    assert runtime is not None
    assert isinstance(runtime.transcriber, EnsembleTranscriber)
    assert runtime.transcriber.model == "small+tiny"
    assert len(created) == 2
    assert {stat["model"] for stat in hub.pool.stats()} == {"small", "tiny"}
    await hub.close_all()
    assert all(item.closed for item in created)


def test_settings_clean_ensemble_list() -> None:
    settings = SessionSettings(asr_ensemble=[" tiny ", "tiny", "", "small"])
    assert settings.asr_ensemble == ["tiny", "small"]


def test_fusion_handles_insertions_deletions_substitutions_and_primary_failure() -> None:
    deletion = fuse_candidates(
        [
            FusionCandidate("large-v3", "one two three four", weight=1.0),
            FusionCandidate("small", "one three four", weight=0.5),
        ],
        primary_model="large-v3",
    )
    assert deletion.text == "one two three four"
    assert deletion.primary_agreement is True

    substitution = fuse_candidates(
        [
            FusionCandidate("large-v3", "the cat sat", weight=1.0),
            FusionCandidate("small", "the dog sat", weight=0.5),
        ],
        primary_model="large-v3",
    )
    assert substitution.text == "the cat sat"

    primary_failed = fuse_candidates(
        [
            FusionCandidate("large-v3", "", error="timeout", weight=1.0),
            FusionCandidate("small", "hello world", weight=0.6),
        ],
        primary_model="large-v3",
    )
    assert primary_failed.text == "hello world"
    assert primary_failed.primary_agreement is False


@pytest.mark.asyncio
async def test_ensemble_timeout_keeps_fast_candidate() -> None:
    primary = FixedTranscriber("large-v3", "hello world")
    slow = FixedTranscriber("small", "hello word", delay=1.0)
    ensemble = EnsembleTranscriber([("large-v3", primary), ("small", slow)], timeout_s=0.02)
    result = await ensemble.transcribe(np.zeros(1600, dtype=np.int16), 16_000, "en")
    assert result.text == "hello world"
    slow_candidate = next(item for item in result.candidates if item["model"] == "small")
    assert slow_candidate["error"]


@pytest.mark.asyncio
async def test_disabling_ensemble_releases_extra_lease(tmp_path: Path) -> None:
    created: list[FixedTranscriber] = []

    def factory(spec: AsrSpec):
        item = FixedTranscriber(spec.model, "ok")
        created.append(item)
        return item

    settings = Settings(
        data_dir=tmp_path,
        asr_engine="mock",
        llm_engine="mock",
        tts_engine="mock",
        record_audio=False,
        asr_ensemble=("tiny",),
    )
    engines = EngineStatus(
        asr_engine="faster-whisper",
        asr_model="base",
        llm_engine="mock",
        llm_model="mock",
        asr_available=("mock", "faster-whisper"),
    )
    store = Store(tmp_path / "swap.db")
    pool = ModelPool(factory)
    hub = RuntimeHub(store, settings, engines, pool=pool)
    session = store.create_session(
        "swap",
        SessionSettings(asr_engine="auto", asr_model="small", asr_ensemble=["tiny"]).model_dump(),
    )
    runtime = await hub.get(session["id"])
    assert runtime is not None
    assert len(runtime._transcriber_leases) == 2

    runtime.settings = runtime.settings.model_copy(update={"asr_ensemble": []})
    await runtime._swap_transcriber()

    assert not isinstance(runtime.transcriber, EnsembleTranscriber)
    stats = {item["model"]: item for item in pool.stats()}
    assert stats["small"]["refcount"] == 1
    assert stats["tiny"]["refcount"] == 0
    await hub.close_all()


def test_german_language_weights_and_punctuation_tokenisation() -> None:
    assert model_weight("apple-speech", "de") == 0.85
    assert model_weight("apple-speech", "de-DE") == 0.85
    assert model_weight("cohere-transcribe-14-lang", "de") == 1.45
    assert model_weight("apple-speech", "en") == 0.60
    result = fuse_candidates(
        [
            FusionCandidate("large-v3", "you'd top-platzierte »Ha, test.", weight=1.0),
            FusionCandidate("small", "you d top platzierte Ha test", weight=0.5),
        ],
        primary_model="large-v3",
    )
    assert result.text == "you'd top-platzierte »Ha, test."


def test_fusion_prunes_low_support_insertions_but_keeps_consensus_insertions() -> None:
    pruned = fuse_candidates(
        [
            FusionCandidate("large-v3", "hello world", weight=1.0),
            FusionCandidate("small", "hello tiny world", weight=0.6),
            FusionCandidate("parakeet-tdt-0.6b-v3", "hello world", weight=0.65),
        ],
        primary_model="large-v3",
    )
    assert pruned.text == "hello world"

    consensus = fuse_candidates(
        [
            FusionCandidate("large-v3", "hello world", weight=1.0),
            FusionCandidate("small", "hello big world", weight=0.6),
            FusionCandidate("parakeet-tdt-0.6b-v3", "hello big world", weight=0.65),
        ],
        primary_model="large-v3",
    )
    assert consensus.text == "hello big world"


def test_fusion_votes_deletions_and_keeps_tied_words() -> None:
    deleted = fuse_candidates(
        [
            FusionCandidate("large-v3", "hello very world", weight=1.0),
            FusionCandidate("small", "hello world", weight=0.7),
            FusionCandidate("parakeet-tdt-0.6b-v3", "hello world", weight=0.7),
        ],
        primary_model="large-v3",
    )
    assert deleted.text == "hello world"

    tied = fuse_candidates(
        [
            FusionCandidate("large-v3", "hello very world", weight=1.0),
            FusionCandidate("small", "hello world", weight=0.6),
            FusionCandidate("parakeet-tdt-0.6b-v3", "hello world", weight=0.4),
        ],
        primary_model="large-v3",
    )
    assert tied.text == "hello very world"
