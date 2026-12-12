---
sidebar_position: 1
title: "ADR 0001 · Local-first inference"
---

# ADR 0001 — Local-first inference

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The product is a live conversation assistant. Streaming a microphone to a hosted
API is the shortest path to quality, but it creates a hard dependency on vendor
availability, adds per-minute cost, and makes the tool unusable in rooms where
audio cannot leave the building (clinics, legal, studios, workshops).

## Decision

Run speech-to-text and reasoning on the host by default:

- **ASR:** faster-whisper / CTranslate2, with optional Parakeet TDT v3 via
  sherpa-onnx. Both run on the host.
- **LLM:** Ollama over localhost.
- **State:** SQLite on disk.
- **UI:** static dashboard served locally.

No feature may require a hosted inference API. Optional integrations must be
explicitly configured and can be disabled.

## Consequences

- First-run cost includes a model download; UX must explain it.
- Quality depends on the user's hardware and chosen model.
- We need deterministic mock engines so CI and offline demos still exercise the
  full pipeline.
- The architecture is naturally privacy-preserving, which becomes a product
  differentiator rather than a compliance afterthought.
- Multi-tenant hosting is possible later, but it is not the default deployment.
