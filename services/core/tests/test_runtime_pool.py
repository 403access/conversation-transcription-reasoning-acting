from __future__ import annotations

import time
from pathlib import Path

import pytest

from ctra.asr.pool import AsrSpec, ModelPool
from ctra.config import Settings
from ctra.engines import EngineStatus
from ctra.runtime import RuntimeHub, SessionCapacityError
from ctra.schemas import SessionSettings
from ctra.store import Store
from tests.test_pool import FakeTranscriber


def make_hub(tmp_path: Path, **overrides) -> tuple[RuntimeHub, Store, list[FakeTranscriber]]:
    created: list[FakeTranscriber] = []

    def factory(spec: AsrSpec) -> FakeTranscriber:
        transcriber = FakeTranscriber()
        created.append(transcriber)
        return transcriber

    settings = Settings(
        data_dir=tmp_path,
        asr_engine="mock",
        llm_engine="mock",
        tts_engine="mock",
        record_audio=False,
        **overrides,
    )
    engines = EngineStatus(
        asr_engine="faster-whisper",
        asr_model="base",
        llm_engine="mock",
        llm_model="mock",
        asr_available=("mock", "faster-whisper"),
    )
    store = Store(tmp_path / "test.db")
    pool = ModelPool(factory, idle_seconds=settings.model_idle_s)
    hub = RuntimeHub(store, settings, engines, pool=pool)
    return hub, store, created

pytestmark = pytest.mark.asyncio


async def test_two_sessions_share_one_model_instance(tmp_path: Path) -> None:
    hub, store, created = make_hub(tmp_path, model_idle_s=300)
    settings = SessionSettings().model_dump()
    first_session = store.create_session("one", settings)
    second_session = store.create_session("two", settings)

    first = await hub.get(first_session["id"])
    second = await hub.get(second_session["id"])

    assert first is not None and second is not None
    assert first.transcriber is second.transcriber
    assert len(created) == 1
    assert hub.pool.stats()[0]["refcount"] == 2

    await hub.close(first_session["id"])
    assert hub.pool.stats()[0]["refcount"] == 1
    await hub.close(second_session["id"])
    assert hub.pool.stats()[0]["refcount"] == 0

    await hub.close_all()
    assert created[0].closed is True


async def test_session_cap_rejects_a_new_runtime(tmp_path: Path) -> None:
    hub, store, _ = make_hub(tmp_path, max_sessions=1)
    settings = SessionSettings().model_dump()
    first_session = store.create_session("one", settings)
    second_session = store.create_session("two", settings)

    await hub.get(first_session["id"])

    with pytest.raises(SessionCapacityError):
        await hub.get(second_session["id"])

    await hub.close_all()


async def test_idle_runtime_is_evicted_and_released(tmp_path: Path) -> None:
    hub, store, created = make_hub(tmp_path, model_idle_s=0)
    session = store.create_session("idle", SessionSettings().model_dump())
    runtime = await hub.get(session["id"])
    assert runtime is not None
    assert hub.stats()["sessions"] == 1

    runtime._last_activity = time.monotonic() - 1
    evicted = await hub.evict_idle()

    assert evicted == 1
    assert hub.stats()["sessions"] == 0
    assert hub.pool.stats() == []
    assert created[0].closed is True

    await hub.close_all()


async def test_reconnecting_after_eviction_creates_a_fresh_runtime(tmp_path: Path) -> None:
    hub, store, created = make_hub(tmp_path, model_idle_s=0)
    session = store.create_session("idle", SessionSettings().model_dump())
    first = await hub.get(session["id"])
    assert first is not None

    first._last_activity = time.monotonic() - 1
    await hub.evict_idle()

    second = await hub.get(session["id"])
    assert second is not None
    assert second is not first
    assert len(created) == 2

    await hub.close_all()
