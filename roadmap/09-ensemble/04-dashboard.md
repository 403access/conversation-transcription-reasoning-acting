---
sidebar_position: 4
title: "E-4 · Dashboard and profiles"
description: Make opt-in ensembles selectable, observable and understandable in profiles, settings and the Accuracy page.
---

# E-4 · Dashboard and profiles

**Goal:** let an operator choose an ensemble profile, see which candidates ran
and what they contributed, and compare fused results with single models without
cluttering the normal transcript view.

**Stage:** 💭 Exploring · **Owner:** dashboard + core

Part of [T-09 · Ensemble ASR](./index.md). Detailed design:
[Ensemble transcription](/ensemble).

## Done when

- [ ] A profile or session setting can opt into an ensemble and shows its
      candidates, memory footprint and availability requirements.
- [ ] Transcript/detail views show fusion state and per-candidate diagnostics
      only when relevant or in debug detail.
- [ ] Accuracy analysis can compare fused outcomes with single models and shows
      per-candidate wins/losses.
- [ ] Docs explain how to enable, interpret and roll back an ensemble.

## Tasks

### ENS-4.1 · Settings and profile UX — 💭

- [ ] Represent ensemble candidates and primary model clearly in the session
      settings UI (multi-select with ordering/weights only if needed).
- [ ] Show availability, missing models and estimated RAM/disk/CPU for the
      whole stack; warn when the host is insufficient.
- [ ] Surface ensemble mode/degraded state in the session header and engine
      badges.
- [ ] Add localization strings in English and German.

### ENS-4.2 · Transcript and diagnostics UI — 💭

- [ ] Show the fused transcript normally; indicate that multiple models voted
      without duplicating text by default.
- [ ] Add an expandable/debug view with candidate texts, latencies, errors and
      the chosen output.
- [ ] Visually distinguish fallback-to-primary and missing-candidate states.
- [ ] Keep existing session/event types and tests working when no ensemble is
      active.

### ENS-4.3 · Accuracy page integration — 💭

- [ ] Add ensemble results to the stored evaluation schema/summaries and
      comparison views.
- [ ] Visualise fused vs single-model WER/latency and per-candidate win/loss
      contributions.
- [ ] Keep single-model benchmarks and charts unchanged.
- [ ] Extend Playwright coverage for ensemble settings/diagnostics if the UI
      contract changes.

### ENS-4.4 · Profile and documentation updates — 💭

- [ ] Add one or more opt-in ensemble profiles only after E-5 gates pass.
- [ ] Keep default and low-resource profiles single-model.
- [ ] Update profiles/configuration/testing docs and the ensemble design page
      with measured recommendations and limitations.
- [ ] Document how to disable/rollback an ensemble and free model memory.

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
