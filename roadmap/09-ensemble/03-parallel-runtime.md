---
sidebar_position: 3
title: "E-3 · Parallel runtime"
description: Run opt-in ASR candidates concurrently through the existing model pool and fuse their transcripts deterministically.
---

# E-3 · Parallel runtime

**Goal:** add an opt-in ensemble path that leases and transcribes multiple
models in parallel, fuses outputs with bounded latency, and preserves the
current single-model runtime as the default.

**Stage:** 💭 Exploring · **Owner:** core

Part of [T-09 · Ensemble ASR](./index.md). Detailed design:
[Ensemble transcription](/ensemble).

## Done when

- [ ] A session can resolve an ensemble of models from settings/profile while
      the existing single-model path is unchanged.
- [ ] Candidate models are leased from `ModelPool` and transcribed concurrently
      with per-model timeout, cancellation and failure isolation.
- [ ] Fusion is deterministic, unit-tested and falls back to the primary model
      on empty/invalid fused output.
- [ ] Utterance metadata records per-candidate outcomes for diagnostics without
      breaking existing clients.
- [ ] Memory and p95 latency stay within the profile budget in representative
      tests.

## Tasks

### ENS-3.1 · Configuration and resolution — 💭

- [ ] Define the ensemble setting shape: ordered candidate list, optional fusion
      weights, timeouts and primary model.
- [ ] Extend session settings/profile schemas and validation; reject unknown or
      duplicate candidates with actionable errors.
- [ ] Preserve `asr_engine`/`asr_model` behaviour for existing sessions.
- [ ] Add availability/footprint reporting for every candidate in the stack.

### ENS-3.2 · Parallel transcription path — 💭

- [ ] Acquire one `ModelLease` per candidate and release/swap atomically when
      settings change or the session closes.
- [ ] Run candidates on the same PCM with `asyncio.gather` (or a bounded task
      group) and a per-model timeout.
- [ ] Isolate failures: a missing, slow or erroring candidate contributes no
      vote and records a visible error; the primary still succeeds.
- [ ] Ensure session-level concurrency and cancellation do not leak leases or
      block the WebSocket.
- [ ] Cover mock-path concurrency, timeout, cancellation and failure tests.

### ENS-3.3 · Fusion implementation — 💭

- [ ] Implement word normalisation and alignment from E-1 in runtime code
      behind a pure function.
- [ ] Apply configured weights/tie-breaks; keep fusion CPU cost bounded for
      long utterances.
- [ ] Fall back to the primary model when fusion returns empty or fails sanity
      checks.
- [ ] Add deterministic unit tests with hand-crafted candidate sets covering
      insertions, deletions, substitutions, punctuation/case and failures.

### ENS-3.4 · Telemetry and protocol — 💭

- [ ] Extend utterance payloads/config minimally to expose fusion mode,
      candidate models, selected/failed candidates and visible degraded notes.
- [ ] Update `docs/docs/protocol.md` and dashboard TypeScript types in the same
      change as the event contract.
- [ ] Include ensemble latency in benchmark/metrics records.
- [ ] Keep normal UI transcript output clean; detailed candidates stay behind
      debug detail.

## Acceptance criteria

- Single-model sessions perform and behave exactly as before.
- An ensemble session produces the fused transcript and never hangs on one
  slow candidate.
- Mock tests require no real model downloads and cover success, failure and
  timeout paths.

## Dependencies

- E-1 fusion algorithm and weights.
- Existing `ModelPool`/`SharedTranscriber` infrastructure in T-02.
- E-5 budgets for profile gating.

## Risks

| Risk | Mitigation |
| --- | --- |
| Parallel decodes contend for CPU/GPU across sessions | Existing per-model semaphore, explicit opt-in, queue/latency metrics |
| Memory pressure from resident candidates | Resource estimates and preflight checks; lazy leases; cap candidate count |
| Event contract drift | Protocol/docs/types updated together; contract tests |
| Fusion adds tail latency on long utterances | Benchmark fusion CPU time; bound/optimise alignment |
