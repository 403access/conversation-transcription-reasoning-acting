---
sidebar_position: 0
title: Roadmap overview
description: Nine high-level tasks, each with its own task-level roadmap.
---

# Roadmap

This is the canonical roadmap. The nine high-level tasks below each own a
sub-roadmap with task ids, checklists, acceptance criteria and dependencies.
Documentation is published from this folder at `/roadmap/…`.

## Status legend

| Status | Meaning |
| --- | --- |
| ✅ Shipped | In `main`, covered by tests |
| 🚧 In progress | Actively being extended |
| ⏳ Next | Committed for the next milestone |
| 💭 Exploring | Design only, no commitment |

## Milestones

| Milestone | Theme | Exit criterion | Status |
| --- | --- | --- | --- |
| **M0** | Foundation | Repo, CI, docs site and marketing site deploy from `main` | ✅ |
| **M1** | Vertical slice | Mic → transcript → reasoning → actions works end-to-end locally | ✅ |
| **M2** | Real-model hardening | Partial transcripts, latency budgets, accuracy and load tests | 🚧 |
| **M3** | Multi-user operations | Auth, shared sessions, multi-worker runtime | ⏳ |
| **M4** | Action ecosystem | Approvals, local connectors, streaming voice, plugin surface | 💭 |
| **M5** | Ensemble transcription | Opt-in multi-model ASR fuses neural and traditional voters when quality and latency budgets pass | 💭 |

## High-level tasks

| Id | Task | Goal | Status |
| --- | --- | --- | --- |
| T-01 | [Capture](./01-capture.md) | Reliable browser audio into the core | ✅ |
| T-02 | [Transcribe](./02-transcription.md) | Accurate, bounded-latency local STT | ✅ |
| T-03 | [Reason](./03-reasoning.md) | Streamed local reasoning over live context | ✅ |
| T-04 | [Act](./04-acting.md) | A small, safe action surface | ✅ |
| T-05 | [Dashboard](./05-dashboard.md) | A dashboard that makes the loop legible | ✅ |
| T-06 | [Quality](./06-quality.md) | Deterministic tests and latency budgets | 🚧 |
| T-07 | [Ship](./07-ship.md) | Docs, site and deployment on GitHub | 🚧 |
| T-08 | [Profiles](./08-profiles.md) | Named model stacks and reasoning cadences | ✅ |
| T-09 | [Ensemble ASR](./09-ensemble/index.md) | Opt-in parallel transcription, traditional engines and quality-gated fusion | 💭 |

## Cross-cutting rules

- A checked task means the acceptance line is true in `main` and covered by a
  test or a documented manual check.
- Engine-specific work must preserve mock behaviour; CI never downloads models.
- Any change to the event contract updates `docs/docs/protocol.md` and the
  dashboard types in the same pull request.
- Security-sensitive work (auth, connectors, action approvals) starts with an
  ADR.

## Related docs

- [Architecture](/architecture) — how the modules fit together.
- [Testing](/testing) — what CI actually runs.
- [Contributing](/contributing) — workflow and PR checklist.
