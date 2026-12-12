---
sidebar_position: 9
title: FAQ
description: Common questions about locality, models, latency and limits.
---

# FAQ

### Does any audio leave my machine?

No. The browser streams PCM to a WebSocket on localhost, the server writes
transcripts to local SQLite, and reasoning goes to Ollama on localhost. There is
no telemetry and no hosted API client in the codebase.

### Do I need a GPU?

No. `tiny.en` and `base.en` work on CPU. faster-whisper falls back to CPU with
int8 if an accelerated device fails to load. Reasoning speed depends on the
Ollama model; a 3B model is comfortable on Apple Silicon.

### Why is reasoning sometimes a mock?

`auto` mode probes the engine. If faster-whisper is not installed or Ollama does
not answer within 1.5 seconds, the session uses a deterministic mock and says so
in the dashboard. This keeps demos, tests and offline work functional.

### Which Chinese, German, … languages are supported?

faster-whisper supports many languages. Set the session language or choose
auto-detect. The default `tiny.en` is English-only; use `tiny`, `base`, `small`
or larger multilingual checkpoints for other languages.

### Can I use another STT or LLM?

The protocols in `asr/base.py` and `llm/base.py` are small. Add an adapter and a
branch in `engines.py`. The event contract does not change.

### Why WebSockets instead of HTTP POST per chunk?

Ordering, latency and backpressure are simpler on one connection. Binary frames
carry audio without base64 overhead, and JSON text frames carry control and
events on the same session.

### Can multiple people watch the same session?

Yes — several clients can connect to the same session id and all receive events.
Only the client that captured a microphone sends audio. Authentication and
per-user permissions are not implemented yet.

### Where are notes and tasks stored?

In the `artifacts` table of `data/ctra.db`, linked to the action that created
them. Export a session to get a Markdown copy.

### How do I reset everything?

Stop the core and delete `data/ctra.db` (plus `-wal` and `-shm` files). The
schema is recreated on next start. This is pre-1.0 software and has no
migrations.

### Why does the first utterance take long?

Whisper lazily downloads its model on first use. Watch the uvicorn log; later
utterances use the in-memory model.

### Is this production ready?

No. The vertical slice is real and tested, but it is single-process, unauthenticated
and pre-1.0. The [roadmap](/roadmap) names the gaps explicitly.
