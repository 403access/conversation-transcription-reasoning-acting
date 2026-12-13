---
sidebar_position: 4
title: Architecture
description: Components, event flow and the design decisions that keep the loop local.
---

# Architecture

## Repository layout

```
apps/dashboard      React + Vite dashboard (mic capture + live UI)
apps/marketing      Astro static marketing site (GitHub Pages)
docs                Docusaurus documentation (also deployed via Pages)
e2e                 Playwright suite, fake-audio fixture and config
roadmap             High-level tasks, each with its own sub-roadmap
services/core       FastAPI service: audio, ASR, LLM, actions, SQLite
```

## Core modules

| Module | Responsibility |
| --- | --- |
| `ctra.main` | App factory, lifespan, CORS, engine detection |
| `ctra.api` | REST routes and the `/ws/{session_id}` endpoint |
| `ctra.runtime` | Per-session runtime, audio queue, debounce, fan-out |
| `ctra.recordings` | Append-only PCM recordings, WAV range responses and metadata |
| `ctra.benchmark` | Replay segmenter, multi-model ASR benchmark and WER |
| `ctra.asr_eval` | Film fixtures, caption references, accuracy runs and stored results |
| `ctra.audio.segmenter` | Energy VAD with pre-roll, hangover and forced cuts |
| `ctra.asr.*` | faster-whisper and sherpa-onnx/Parakeet adapters plus the deterministic mock |
| `ctra.llm.*` | Ollama streaming adapter, mock and action block parser |
| `ctra.tts.*` | macOS `say`, Linux `espeak` and deterministic mock voice |
| `ctra.actions` | Validation and execution of the tiny action surface |
| `ctra.store` | SQLite schema and queries |
| `ctra.engines` | Availability probing, fallbacks, engine metadata |

## Runtime flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as WebSocket
  participant S as Segmenter
  participant A as ASR worker
  participant R as Reasoner
  participant D as SQLite
  participant F as Recording file

  B->>W: binary PCM (configured interval, 100 ms default)
  W->>F: append raw PCM first
  W->>S: push(int16)
  S-->>W: audio.level
  S->>A: Segment (on silence)
  A->>D: utterance.final
  A-->>W: utterance.final
  Note over W: debounce 1500 ms
  W->>R: chat(messages)
  R-->>W: reasoning.delta (stream)
  R->>W: reasoning.final
  W->>D: actions + artifacts
  W-->>B: action.executed
  W->>T: synthesize(reply)
  T-->>W: WAV + duration
  W-->>B: speech.final (base64 WAV)
```

The socket is bidirectional and multiplexed. Browsers send raw audio frames
(binary) and JSON control messages (text). Every connected client receives all
server events, so a viewer-only tab works without owning a microphone.

## Design decisions

### VAD segmentation instead of fixed windows

Fixed 5-second windows chop words and produce awkward partial phrases.
The energy segmenter keeps 240 ms of pre-roll, closes on 650 ms of silence and
force-cuts at 15 s. That keeps utterances semantically whole while bounding
latency. Partial transcripts are an explicit roadmap item, not an accident.

### One WebSocket per session

REST is used for CRUD and history. Everything live — audio up, events down —
goes over one socket. This keeps ordering obvious and means a session can be
opened in several tabs. Action events carry their artifact inline so clients do
not need a follow-up fetch.

### Mock engines are first-class

Tests and offline demos need determinism. Mock ASR produces stable phrases and
mock reasoning emits a fixed reply plus action blocks. The same code path,
segmenter, store and event schema are exercised. The UI labels mocks, so they
cannot be mistaken for real inference.

### Record before transcribe

The socket handler appends raw int16 PCM to the session file before it touches
the segmenter or ASR queue. That ordering makes replay and benchmarking a
property of the captured audio, not of whichever model happened to run live.
Recordings are served as a seekable WAV with byte-range support and can be
deleted with the session; `CTRA_RECORD_AUDIO=false` disables persistence.
Benchmarks re-run the same segmenter over a fixed byte limit, then transcribe
each segment with every requested model and record latency percentiles, realtime
factor and optional WER.

### Lazy model loading with degradation

Whisper models download on first use and Ollama may be down. Both engines are
created lazily and can degrade per session: the runtime emits `asr.status` or
`llm.status` with a reason, swaps in the mock, and keeps the session alive.

### Small action contract

The model may only propose `note.add` and `task.create`. The executor rejects
unknown types and invalid payloads, stores a receipt, and never runs shell
commands or network calls. Broader connectors belong behind explicit approvals
(see the roadmap).

### Voice output is local, cancellable and optional

Speech is synthesized on the host by `say` (macOS) or `espeak-ng` (Linux), with a
deterministic mock for tests and systems without a voice binary. The runtime
assigns each utterance a generation, serializes synthesis, and drops results
from older generations; a newer reply, **Stop**, **Voice off**, or the session
closing cancels the active one. Audio is one base64 WAV per reply, fanned out
like every other event so viewer-only tabs hear it too. Raw speech text is
truncated to `CTRA_TTS_MAX_CHARS` and never leaves the machine. See
[Local voice output](./voice.md).

## Concurrency and backpressure

- One ASR worker per session consumes a bounded queue (32 segments). If the
  queue fills, the oldest segment is dropped and a warning is emitted.
- Automatic reasoning is debounced and cancellable; manual reasoning waits on a
  per-session lock so two passes cannot interleave.
- Send paths are serialized per connection; dead sockets are removed on failure.
- Audio frames are converted with `np.frombuffer` and never copied beyond the
  segmenter's frame buffers.

## Known limits (v0.1)

- Single process, in-memory hub; no horizontal scaling.
- No authentication or multi-tenant isolation.
- No diarization, no partial transcripts, no wake word.
- Recordings are raw 16-bit PCM (about 32 KB/s per session) and are not
  compressed or rotated automatically.
- English-centric defaults, though whisper supports many languages.
- Actions only write local artifacts; no external connectors.
- Voice output is one WAV per reply, with explicit cancellation but no acoustic
  barge-in or streaming chunks. Screen capture and calendar integration are not
  implemented.

Each of these appears in the [roadmap](/roadmap) with acceptance criteria.
