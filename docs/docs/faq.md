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

### Does the spoken reply leave my machine?

No. The reasoning text is synthesized by a local OS voice (`say` on macOS,
`espeak-ng` on Linux) or the deterministic mock. The WAV is streamed over the
same localhost WebSocket and never uploaded; it is not written to disk.

### Why is the voice a tone instead of speech?

`CTRA_TTS_ENGINE=auto` falls back to the mock when no `say`/`espeak` binary is
available, and tests force it. The mock keeps the protocol and UI deterministic;
the dashboard badges it so a demo is not mistaken for a real voice. See
[Local voice output](./voice.md).

### Can I turn the voice off or change it?

Yes. **Voice off** in the session header disables automatic narration and stops
the current reply; the speaker icon replays a single reply. **Settings → Voice**
chooses an installed OS voice. `CTRA_TTS_AUTO_SPEAK` sets the default for new
sessions.

### Do I need a GPU?

No. `tiny.en` and `base.en` work on CPU. faster-whisper falls back to CPU with
int8 if an accelerated device fails to load. Parakeet via sherpa-onnx is also
CPU-only int8. Reasoning speed depends on the Ollama model; a 3B model is
comfortable on Apple Silicon.

### Which STT engine should I use?

`auto` prefers faster-whisper when it is installed and falls back to
sherpa-onnx/Parakeet, then the mock. Use **Settings → STT engine** to force one:

- **faster-whisper** — broadest language coverage and already the default.
- **sherpa-onnx** — Parakeet TDT v3, CPU int8, 25 European languages including
  German. On the M3 it measured ~0.03–0.05 RTF on short clips, faster than
  Whisper `base`/`small`, with better German output on the same sample.
- **mock** — deterministic offline fallback for tests and demos.

### Why is reasoning sometimes a mock?

`auto` mode probes the engine. If faster-whisper is not installed or Ollama does
not answer within 1.5 seconds, the session uses a deterministic mock and says so
in the dashboard. This keeps demos, tests and offline work functional.

### Which Chinese, German, … languages are supported?

faster-whisper supports many languages, and Parakeet covers 25 European
languages including German. Set the session language or choose auto-detect. The
default `base` is multilingual; use `tiny`, `small` or larger Whisper
checkpoints for other languages.

### Can I use another STT or LLM?

The protocols in `asr/base.py` and `llm/base.py` are small. CTRA already ships
two real STT engines (`faster-whisper` and `sherpa-onnx`) plus the mock. Add
another adapter and register it in `ctra/asr/catalog.py` and `engines.py`; the
event contract does not change.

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
