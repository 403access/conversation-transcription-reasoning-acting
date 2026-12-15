---
sidebar_position: 5
title: "E-5 · Evaluation and rollout"
description: Measure fused quality, latency and resource cost, enforce budgets, and decide whether an ensemble ships opt-in.
---

# E-5 · Evaluation and rollout

**Goal:** prove the ensemble's quality and performance claims on the tracked
catalog, enforce budgets, and roll out only the stacks that pass the decision
gates.

**Stage:** 🚧 In progress (offline comparison mode and reports shipped) · **Owner:** quality + core + docs

Part of [T-09 · Ensemble ASR](./index.md). Detailed design:
[Ensemble transcription](/ensemble).

## Done when

- [ ] The accuracy harness supports an ensemble/fused run with reproducible
      WER, p95 latency, RTF, failures and per-candidate breakdowns.
- [ ] Measured reports cover quality-first and low-latency candidate pools on
      the full 500-clip catalog, including per-language/profile slices.
- [ ] Latency/memory/load gates and CI checks protect the single-model path.
- [ ] A dated report and decision record state which profiles, if any, ship as
      opt-in ensembles, with rollback guidance.

## Tasks

### ENS-5.1 · Evaluation harness support — 🚧

- [x] Add an ensemble/fused evaluation mode without changing existing
      single-model score files (offline stored-row simulation API + Accuracy tab).
- [ ] Record fused rows plus candidate-side WER/latency/failures (done) and
      fusion CPU time (pending).
- [x] Add tests for mock/failure/timeout/missing-model cases.
- [x] Keep stored result schema backward-compatible for the dashboard.

### ENS-5.2 · Quality and slice reporting — 🚧

- [x] Run quality-first, balanced and low-latency pools across all 500 stored
      clips (offline transcript fusion; live decode latency is not part of this
      simulation).
- [ ] Report per-language/profile slices (done in API) plus speaker-count and
      duration slice regressions (pending).
- [x] Verify no catastrophic failures when one candidate is missing, slow or
      unsupported for a language (timeout/failure/unavailable candidate tests).
- [x] Archive reports in `reports/asr-accuracy/` and link them from docs.

### ENS-5.3 · Performance and load gates — 💭

- [ ] Measure parallel wall-clock, fusion overhead and memory for each profile
      stack on the reference machine.
- [ ] Add p95/memory budgets or documented preflight checks for ensemble
      profiles; keep mock CI fast and offline.
- [ ] Test multi-session contention with shared model leases and cancellation.
- [ ] Ensure single-model latency and memory do not regress in benchmarks.

### ENS-5.4 · Rollout and decision record — 🚧

- [ ] Apply gates G0–G3 per candidate pool and write the decision record
      (G0 documented: quality 9.21%, balanced 9.99%, low-latency 11.61% and
      all-model 9.17% beat best single overall; the Apple-Speech-primary
      `german-realtime` pool reaches 4.94% on 253 German fixtures with every
      member RTF > 1 and ships as an opt-in profile, while accuracy-first
      German reaches 4.82%; G2/G3 live latency/memory measurements and a full
      non-German Cohere run remain pending).
- [ ] Ship only passing profiles as opt-in defaults-off; document resource
      requirements and expected gains. Supported via session/profile `asr_ensemble`
      setting; no built-in ensemble profile has been added yet.
- [x] Provide rollback: disable ensemble selection, release extra leases and
      return to the primary model without restarting unrelated sessions.
- [x] Update README/docs/roadmap status and release notes.

## Acceptance criteria

- Published numbers are reproducible from documented commands and stored
  reports.
- A failing profile is not recommended or surfaced as default, even if its
  fusion path exists.
- Rolling back an ensemble session leaves a healthy single-model session and
  frees pooled models when no longer referenced.

## Dependencies

- E-1 offline evidence, E-2 selected engine (if any), E-3 runtime, E-4 UI.
- T-06 quality/latency gates and T-07 release/docs workflow.

## Risks

| Risk | Mitigation |
| --- | --- |
| Benchmark gains do not survive realistic contention | Multi-session load tests and conservative gates |
| Long real-model runs make CI impractical | Offline/mock CI + optional self-hosted real-model nightly |
| Report claims drift from implementation | Archive raw results, commands and dated decision record |
| Rollback leaves models resident or sessions broken | Lease refcounting tests and explicit rollback tests |
