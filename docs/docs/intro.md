---
slug: /
sidebar_position: 1
title: Introduction
description: What CTRA is, why it exists, and what already works.
---

# CTRA

**Conversation · Transcription · Reasoning · Acting.** A local-first voice loop:
live microphone audio becomes a transcript, a local language model reasons about
the recent context, and a small action layer executes what it proposes — all on
one machine.

```mermaid
flowchart LR
  MIC[Microphone] -->|16 kHz PCM| WS[WebSocket]
  WS --> VAD[Energy VAD]
  VAD --> ASR[faster-whisper / Parakeet]
  ASR --> BUS[(Event bus)]
  BUS --> DASH[Dashboard]
  ASR --> DEB[Debounce]
  DEB --> LLM[Ollama]
  LLM --> PARSE[Action parser]
  PARSE --> ACT[Action executor]
  ACT --> DB[(SQLite)]
  LLM --> TTS[Local TTS]
  TTS --> BUS
  LLM --> BUS
  ACT --> BUS
```

## Why this exists

Most "AI meeting assistant" products stream your microphone to a vendor. CTRA
takes the opposite constraint as the starting point: **audio and inference stay
on the host**. The interesting engineering is the plumbing that makes that feel
live — segmentation, backpressure, streaming tokens, partial state, and an
action surface small enough to trust.

## What works today (v0.1 vertical slice)

| Area | Status |
| --- | --- |
| Browser microphone capture (AudioWorklet, 16 kHz mono PCM) | Shipped |
| WebSocket transport with per-session fan-out | Shipped |
| Energy-based VAD with pre-roll, hangover and forced cuts | Shipped |
| faster-whisper transcription with lazy loading and mock fallback | Shipped |
| Optional Parakeet TDT v3 through sherpa-onnx with per-session selection | Shipped |
| Ollama streaming reasoning with debounce and context window | Shipped |
| Action parsing, validation and execution (notes, tasks) | Shipped |
| SQLite persistence and Markdown export | Shipped |
| Recorded audio replay (seekable WAV) and multi-model ASR benchmarks | Shipped |
| Local voice output (`say`, `espeak`, mock) with replay and stop | Shipped |
| Dashboard: sessions, live transcript, reasoning, artifacts, settings | Shipped |
| Playwright end-to-end suite with a fake microphone and stubbed audio | Shipped |
| German end-to-end: multilingual STT, reasoning, actions, voice and UI | Shipped |
| Pipeline profiles for different model stacks and reasoning cadences | Shipped |
| Partial transcripts, diarization, streaming voice chunks, multi-user | Roadmap |

:::info Mock engines
If no real STT engine is installed, or Ollama is not running, CTRA starts with
deterministic mocks. The full pipeline — segmentation, events, persistence,
actions — still runs. The dashboard labels the active engines so a demo is never
mistaken for real inference.
:::

## Read next

- [Getting started](./getting-started.md) — install and run in about five minutes.
- [Architecture](./architecture.md) — components, event flow, concurrency, limits.
- [WebSocket protocol](./protocol.md) — the exact event contract.
- [Roadmap](/roadmap) — seven high-level tasks, each with its own task list.
