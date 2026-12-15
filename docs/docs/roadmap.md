---
sidebar_position: 7
slug: /roadmap-overview
title: Roadmap
description: Milestones and links to the nine task-level roadmaps.
---

# Roadmap

The roadmap is split into nine high-level tasks. Each has a dedicated
sub-roadmap with task ids, checkboxes, acceptance criteria, dependencies and
risks. The canonical files live in [`roadmap/`](https://github.com/403access/conversation-transcription-reasoning-acting/tree/main/roadmap).

## Milestones

| Milestone | Theme | Status |
| --- | --- | --- |
| **M0** | Repository, CI, docs, site | Shipped |
| **M1** | Local vertical slice | Shipped |
| **M2** | Real-model hardening | Next |
| **M3** | Multi-user and operations | Planned |
| **M4** | Broader action surface | Planned |
| **M5** | Ensemble transcription | In progress |

## Task roadmaps

| Id | Task | Stage | Link |
| --- | --- | --- | --- |
| T-01 | Capture | Shipped | [Capture](/roadmap/capture) |
| T-02 | Transcribe | Shipped | [Transcribe](/roadmap/transcription) |
| T-03 | Reason | Shipped | [Reason](/roadmap/reasoning) |
| T-04 | Act | Shipped | [Act](/roadmap/acting) |
| T-05 | Dashboard | Shipped | [Dashboard](/roadmap/dashboard) |
| T-06 | Quality | In progress | [Quality](/roadmap/quality) |
| T-07 | Ship | In progress | [Ship](/roadmap/ship) |
| T-08 | Profiles | Shipped | [Profiles](/roadmap/profiles) |
| T-09 | Ensemble ASR | In progress | [Ensemble ASR](/roadmap/ensemble) |

## Working agreement

- Every roadmap change updates exactly one status line and the relevant
  checklist, in the same pull request as the code.
- A task is only checked when its acceptance line is true in `main`.
- New scope goes into a new task id, never into an existing checked item.
- "Next" means the next milestone; it does not mean "someday".
