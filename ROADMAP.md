# Roadmap

The canonical roadmap lives in [`roadmap/`](./roadmap) and is also rendered in
the documentation at `/roadmap/`. This file is the high-level index.

## Milestones

| Milestone | Theme | Status |
| --- | --- | --- |
| **M0** | Repository, CI, docs, site | ✅ Shipped |
| **M1** | Local vertical slice | ✅ Shipped |
| **M2** | Real-model hardening | 🚧 In progress |
| **M3** | Multi-user and operations | ⏳ Next |
| **M4** | Broader action surface | 💭 Exploring |
| **M5** | Ensemble transcription | 💭 Exploring |

## High-level tasks

| Id | Task | Goal | Stage | Sub-roadmap |
| --- | --- | --- | --- | --- |
| T-01 | Capture | Browser audio → reliable segmented utterances | ✅ | [`01-capture.md`](./roadmap/01-capture.md) |
| T-02 | Transcribe | Local STT with bounded latency and fallbacks | ✅ | [`02-transcription.md`](./roadmap/02-transcription.md) |
| T-03 | Reason | Streamed local reasoning over live context | ✅ | [`03-reasoning.md`](./roadmap/03-reasoning.md) |
| T-04 | Act | A small, validated action surface | ✅ | [`04-acting.md`](./roadmap/04-acting.md) |
| T-05 | Dashboard | Make the loop legible and controllable | ✅ | [`05-dashboard.md`](./roadmap/05-dashboard.md) |
| T-06 | Quality | Deterministic tests and latency budgets | 🚧 | [`06-quality.md`](./roadmap/06-quality.md) |
| T-07 | Ship | Docs, site, GitHub Pages, releases | 🚧 | [`07-ship.md`](./roadmap/07-ship.md) |
| T-08 | Profiles | Named AI stacks and pipeline cadences | ✅ | [`08-profiles.md`](./roadmap/08-profiles.md) |
| T-09 | Ensemble ASR | Opt-in parallel transcription, traditional engines and quality-gated fusion | 💭 | [`09-ensemble/`](./roadmap/09-ensemble/index.md) |

## What "next" means

- **T-02/T-03:** partial transcripts, latency budgets, accuracy evals, context
  summarisation, injection defences.
- **T-04:** task lifecycle, approval modes, audit log, opt-in local connectors.
- **T-05:** search, approvals UI, accessibility, rename and presence.
- **T-06:** load tests, contract snapshots, browser matrix, coverage gates.
- **T-07:** release packaging, first-run checklist, issue templates, security
  policy.
- **T-09:** offline ROVER evidence, traditional-engine evaluation, parallel
  runtime, dashboard visibility and rollout gates (see [`roadmap/09-ensemble/`](./roadmap/09-ensemble/index.md)).

German is supported end-to-end and tracked under T-02 (multilingual STT),
T-05 (German dashboard) and T-07 (German docs and landing page).

Each sub-roadmap lists tasks with checkboxes and explicit acceptance criteria.
Checkboxes are only ticked when the behaviour is in `main` and tested.
