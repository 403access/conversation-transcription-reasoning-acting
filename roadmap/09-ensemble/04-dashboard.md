---
sidebar_position: 4
title: "E-4 · Dashboard and profiles"
description: Make opt-in ensembles selectable, observable and understandable in profiles, settings and the Accuracy page.
---

# E-4 · Dashboard and profiles

**Goal:** let an operator choose an ensemble profile, see which candidates ran
and what they contributed, and compare fused results with single models without
cluttering the normal transcript view.

**Stage:** 🚧 In progress (settings, diagnostics and ensemble comparison shipped) · **Owner:** dashboard + core

Part of [T-09 · Ensemble ASR](./index.md). Detailed design:
[Ensemble transcription](/ensemble).

## Done when

- [ ] A profile or session setting can opt into an ensemble (done) and shows
      its combined memory footprint and availability requirements (pending).
- [x] Transcript/detail views show fusion state and per-candidate diagnostics
      only when relevant or in the transcript-detail sidebar.
- [x] Accuracy analysis can compare fused outcomes with single models, oracle
      bounds and per-clip candidate transcripts.
- [x] Docs explain how to enable, interpret and roll back an ensemble.

## Tasks

### ENS-4.1 · Settings and profile UX — 🚧

- [x] Represent ensemble candidates and primary model clearly in the session
      settings UI (candidate checkboxes; primary is the selected `asr_model`).
- [ ] Show availability, missing models and estimated RAM/disk/CPU for the
      whole stack; warn when the host is insufficient.
- [ ] Surface ensemble mode/degraded state in the session header and engine
      badges (engine model label + transcript badge exist; degraded header hint
      pending).
- [x] Add localization strings in English and German.

### ENS-4.2 · Transcript and diagnostics UI — ✅

- [x] Show the fused transcript normally; indicate that multiple models voted
      with a compact badge without duplicating text by default.
- [x] Add an expandable/debug view with candidate texts, latencies, errors,
      primary marker and the chosen output.
- [x] Visually distinguish matching, differing, failed and primary candidates,
      including fallback when the primary failed or differed.
- [x] Keep existing session/event types and tests working when no ensemble is
      active.

### ENS-4.3 · Accuracy page integration — 🚧

- [x] Add a dedicated Accuracy Ensemble tab and `GET/POST /api/eval/asr/ensemble`
      comparison API over stored evaluation rows without changing single-model
      score files.
- [ ] Visualise fused vs single-model WER (done), candidate p95 latency in
      transcripts (done), and explicit aggregate win/loss contribution counts
      (pending).
- [x] Keep single-model benchmarks and charts unchanged.
- [ ] Extend Playwright coverage for ensemble settings/diagnostics if the UI
      contract changes.

### ENS-4.4 · Profile and documentation updates — 🚧

- [ ] Add one or more opt-in ensemble profiles only after E-5 gates pass.
- [x] Keep default and low-resource profiles single-model.
- [x] Update profiles/configuration/testing docs and the ensemble design page
      with measured recommendations and limitations.
- [x] Document how to disable/rollback an ensemble and free model memory.

## Acceptance criteria

- Users who do not opt in see no behaviour or layout changes.
- An ensemble profile clearly communicates its extra resource requirements.
- The Accuracy page can explain whether fusion helped, hurt or was inconclusive.

## Dependencies

- E-3 runtime protocol and telemetry.
- T-05 dashboard components and T-08 profile registry/resource planner.
- E-5 measured budgets and report.

## Risks

| Risk | Mitigation |
| --- | --- |
| UI implies every fusion is more accurate | Show measured evidence and per-candidate outcomes honestly |
| Extra diagnostics overwhelm the transcript | Keep detail collapsed/debug-only |
| Profiles recommend stacks that do not fit the host | Availability + resource warnings before start |
