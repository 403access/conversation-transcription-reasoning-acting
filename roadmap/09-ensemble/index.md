---
sidebar_position: 0
title: "T-09 · Ensemble ASR"
description: Opt-in parallel transcription with fusion and traditional engines, gated on measured quality and latency.
---

# T-09 · Ensemble ASR

**Goal:** optionally run multiple ASR models — including traditional
non-Whisper engines when they add value — in parallel on the same utterance,
fuse their transcripts into a better one, and enable the stack only where
measured quality, latency and memory justify it.

**Stage:** 🚧 In progress (opt-in prototype) · **Owner:** core + quality + dashboard + docs

Design: [`docs/docs/ensemble.md`](/ensemble).

## Done when

- [x] Offline fusion experiments on the 500-clip catalog quantify achievable
      WER gains and latency trade-offs and are archived in `reports/`.
- [x] At least one traditional/non-Whisper candidate (Vosk small English) is
      evaluated against the same catalog, with licence, footprint and adapter
      cost documented.
- [x] A session can opt into a parallel ensemble of models through a profile or
      settings field while the single-model path remains the default.
- [x] Fusion is deterministic, failure-isolated and covered by mock-path and
      real-path tests.
- [x] Accuracy evaluation and the dashboard expose per-candidate and fused
      results, including latency and failures.
- [ ] An ensemble is only recommended for profiles whose measured quality,
      p95 latency and memory budgets pass the decision gates below.
- [x] Docs describe usage, limitations, resource costs and rollback.

## High-level phases

Each phase owns a sub-roadmap with task ids, checkboxes, acceptance criteria
and dependencies.

| Phase | Workstream | Sub-roadmap | Stage |
| --- | --- | --- | --- |
| **E-1** | Offline fusion research and decision data | [`01-fusion-research.md`](./01-fusion-research.md) | 💭 Exploring |
| **E-2** | Traditional / non-Whisper engine adapters | [`02-traditional-engines.md`](./02-traditional-engines.md) | 💭 Exploring |
| **E-3** | Parallel ensemble runtime and fusion | [`03-parallel-runtime.md`](./03-parallel-runtime.md) | 💭 Exploring |
| **E-4** | Dashboard visibility, profiles and settings | [`04-dashboard.md`](./04-dashboard.md) | 💭 Exploring |
| **E-5** | Evaluation, budgets and rollout | [`05-evaluation-rollout.md`](./05-evaluation-rollout.md) | 💭 Exploring |

## Decision gates

1. **G0 — Fusion value:** an explainable fusion method beats the best single
   model on the tracked catalog by at least the agreed margin without a
   regression on clean/language slices.
2. **G1 — Candidate value:** a traditional/non-Whisper engine adds measurable
   diversity or quality on the benchmark (or a clearly defined difficult
   slice), with acceptable licence and model size.
3. **G2 — Runtime budget:** opt-in parallel transcription stays inside the
   profile's p95 latency and memory budget, degrades cleanly when one model is
   missing or slow, and does not regress single-model sessions.
4. **G3 — Product value:** the accuracy gain is visible and understandable in
   the dashboard/docs and is worth the extra memory and operational cost for
   the target profiles.

## Dependencies

- T-02 Transcribe provides engines, pooling, leases and the accuracy harness.
- T-06 Quality provides latency/load gates and report conventions.
- T-08 Profiles provides opt-in model stacks and availability checks.
- T-05 Dashboard provides settings, transcript telemetry and accuracy views.
- T-07 Ship provides the docs and release checklist for optional extras.

## Risks

| Risk | Mitigation |
| --- | --- |
| Whisper variants are correlated, so ensemble gains are small | Offline oracle/ROVER evidence first; gate on measured gain, not intuition |
| Parallel models multiply memory and p95 latency | Per-profile budgets, resource estimates, explicit opt-in, lazy leases |
| Traditional engines are much weaker standalone and hurt fusion | Weighted voting, slice analysis, allow "primary-only" fallback |
| Confidence is unavailable in some adapters | Deterministic weighted voting first; add confidence only where genuinely exposed |
| A missing model stalls an utterance | Per-model timeouts, failure isolation and visible metadata |
| Live conversation latency is already high for large models | Separate low-latency vs replay profiles; measure before recommending |
