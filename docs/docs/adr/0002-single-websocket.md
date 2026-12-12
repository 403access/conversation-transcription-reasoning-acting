---
sidebar_position: 2
title: "ADR 0002 · One WebSocket per session"
---

# ADR 0002 — One WebSocket per session

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The dashboard needs to upload audio continuously and render transcripts,
reasoning tokens and action receipts as they happen. Options considered:

1. HTTP POST per audio chunk plus SSE for events.
2. WebRTC for audio and a separate event channel.
3. A single multiplexed WebSocket per session.

## Decision

Use one WebSocket per session. Binary frames carry mono int16 PCM at 16 kHz.
Text frames carry JSON control messages. The server broadcasts JSON events to
every client connected to that session.

REST remains the interface for CRUD and history.

## Consequences

- Upload and download share ordering and lifecycle; no correlation ids for
  audio chunks.
- Viewers can attach to a session without capturing audio.
- Reconnection is simple: the client reconnects and receives a full
  `session.snapshot`.
- One slow consumer could block its own send path; sends are serialized per
  connection and dead sockets are dropped.
- Scaling beyond one process needs a shared broker, which is deliberately out of
  scope for v0.1.
