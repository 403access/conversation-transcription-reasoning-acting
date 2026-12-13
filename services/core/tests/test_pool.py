from __future__ import annotations

import asyncio

import pytest

from ctra.asr.pool import AsrSpec, ModelPool

pytestmark = pytest.mark.asyncio


class FakeTranscriber:
    engine = "fake"
    model = "fake-model"
    device = "cpu"
    compute_type = "int8"

    def __init__(self) -> None:
        self.closed = False
        self.active = 0
        self.max_active = 0

    async def transcribe(self, *args, **kwargs):
        self.active += 1
        self.max_active = max(self.max_active, self.active)
        await asyncio.sleep(0.01)
        self.active -= 1
        return None

    async def close(self) -> None:
        self.closed = True


def make_pool(**kwargs) -> tuple[ModelPool, list[FakeTranscriber]]:
    created: list[FakeTranscriber] = []

    def factory(spec: AsrSpec) -> FakeTranscriber:
        transcriber = FakeTranscriber()
        created.append(transcriber)
        return transcriber

    return ModelPool(factory, **kwargs), created


SPEC = AsrSpec("faster-whisper", "base")


async def test_same_spec_shares_one_instance() -> None:
    pool, created = make_pool()

    first = await pool.acquire(SPEC)
    second = await pool.acquire(SPEC)

    assert len(created) == 1
    assert first.transcriber is second.transcriber
    assert pool.stats()[0]["refcount"] == 2

    await first.release()
    await second.release()
    assert pool.stats()[0]["refcount"] == 0

    await pool.close_all()
    assert created[0].closed is True


async def test_different_specs_get_different_instances() -> None:
    pool, created = make_pool()

    first = await pool.acquire(SPEC)
    second = await pool.acquire(AsrSpec("faster-whisper", "small"))

    assert len(created) == 2
    assert first.transcriber is not second.transcriber

    await first.release()
    await second.release()
    await pool.close_all()


async def test_release_is_idempotent() -> None:
    pool, _ = make_pool()
    lease = await pool.acquire(SPEC)

    await lease.release()
    await lease.release()

    assert pool.stats()[0]["refcount"] == 0
    await pool.close_all()


async def test_idle_model_is_evicted() -> None:
    pool, created = make_pool(idle_seconds=0)
    lease = await pool.acquire(SPEC)
    await lease.release()

    evicted = await pool.evict_idle(ttl=0)

    assert evicted == 1
    assert len(pool) == 0
    assert created[0].closed is True


async def test_eviction_keeps_a_live_lease() -> None:
    pool, created = make_pool(idle_seconds=0)
    lease = await pool.acquire(SPEC)

    assert await pool.evict_idle(ttl=0) == 0
    assert len(pool) == 1
    assert created[0].closed is False

    await lease.release()
    assert await pool.evict_idle(ttl=0) == 1
    await pool.close_all()


async def test_decodes_are_serialised_by_default() -> None:
    pool, created = make_pool()
    first = await pool.acquire(SPEC)
    second = await pool.acquire(SPEC)

    await asyncio.gather(
        first.transcriber.transcribe(),
        second.transcriber.transcribe(),
    )

    assert created[0].max_active == 1
    await first.release()
    await second.release()
    await pool.close_all()


async def test_concurrency_can_be_raised() -> None:
    pool, created = make_pool(concurrency=2)
    first = await pool.acquire(SPEC)
    second = await pool.acquire(SPEC)

    await asyncio.gather(
        first.transcriber.transcribe(),
        second.transcriber.transcribe(),
    )

    assert created[0].max_active == 2
    await first.release()
    await second.release()
    await pool.close_all()


async def test_waiting_count_tracks_queued_decodes() -> None:
    pool, _ = make_pool()
    first = await pool.acquire(SPEC)
    second = await pool.acquire(SPEC)

    active = asyncio.create_task(first.transcriber.transcribe())
    queued = asyncio.create_task(second.transcriber.transcribe())
    await asyncio.sleep(0.002)
    assert first.transcriber.waiting == 1
    await asyncio.gather(active, queued)
    assert first.transcriber.waiting == 0

    await first.release()
    await second.release()
    await pool.close_all()


async def test_a_factory_failure_does_not_poison_the_pool() -> None:
    attempts: list[int] = []

    def factory(spec: AsrSpec) -> FakeTranscriber:
        attempts.append(1)
        if len(attempts) == 1:
            raise RuntimeError("cannot create")
        return FakeTranscriber()

    pool = ModelPool(factory)

    with pytest.raises(RuntimeError):
        await pool.acquire(SPEC)
    lease = await pool.acquire(SPEC)

    assert len(pool) == 1
    assert lease.transcriber is not None
    await lease.release()
    await pool.close_all()
