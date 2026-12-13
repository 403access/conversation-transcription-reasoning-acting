# CTRA — Tech Stack & Architecture Assessment

**Date:** 13 December 2026  
**Project:** CTRA v0.1 (`conversation-transcription-reasoning-acting`)  
**Scope:** tech stack, runtime architecture, hardware/resource behaviour, alternatives and recommendations  
**Machine:** Apple M3 MacBook Air, 8 CPU cores (4P + 4E), 10-core GPU, 24 GB unified memory, macOS 27.2.1  
**Method:** source review, live runs of the real WebSocket pipeline, process RSS measurements, Ollama `/api/chat` + `/api/ps`, and the measurement scripts added under [`services/core/scripts/`](services/core/scripts/).

> **Companion evidence:** detailed measurements, formulas and capacity tables are in
> [`RESOURCE_USAGE_AND_CAPACITY.md`](RESOURCE_USAGE_AND_CAPACITY.md). Model-specific
> alternatives are analysed in [`STT_ANALYSIS.md`](STT_ANALYSIS.md),
> [`TTS_ANALYSIS.md`](TTS_ANALYSIS.md) and the earlier
> [`HARDWARE_ANALYSIS.md`](HARDWARE_ANALYSIS.md). The latency-focused assessment and
> ranked improvement plan are in [`PERFORMANCE_ANALYSIS.md`](PERFORMANCE_ANALYSIS.md)
> and the Docusaurus page [`docs/docs/performance.md`](docs/docs/performance.md).
>
> **PR #9 update:** `origin/main` now ships the shared ASR pool, MPS backend,
> chunked TTS, recording guard, queued fan-out and session-aware diagnostics
> described in the recommendations below. This report records the pre-PR
> baseline and the reasoning; see
> [`NATIVE_PERFORMANCE_PLAN.md`](NATIVE_PERFORMANCE_PLAN.md) for what is now
> shipped, what remains, and the branch-divergence/conflict list.

---

## 1. Bottom line

**The architecture is a good fit for a single-user, local-first voice loop, and the
adapter boundaries are better than average for a v0.1 project. The main problem is
not the stack choice — it is that the runtime is effectively single-session in
resource terms, while the product model exposes sessions as if they were
independent.**

Three measured facts dominate the assessment:

| Fact | Measurement | Why it matters |
| --- | --- | --- |
| Each session builds and keeps its own ASR engine | 4 Whisper `base` sessions: core RSS **65.7 → 923.6 MB**, **+137 MB per extra session** after the first **+447 MB** load; RSS stays at 924 MB after all sockets close | RAM grows with open sessions; there is no shared model pool, idle eviction or session cap |
| Parakeet is much heavier per session than its 640 MB file suggests | 2 Parakeet sessions: **1.95 GB** core RSS, **+753 MB** for the second instance | The German-quality alternative is a poor fit for multiple concurrent sessions as currently wired |
| Raw audio is the disk bottleneck | 16 kHz mono int16 = **110 MiB/hour/session**; current free disk is **4.2 GiB** | An 8-hour meeting is ~0.86 GiB; three concurrent 8-hour sessions are ~2.6 GiB, with no retention or compression |

Add the external Ollama process (`llama3.2:3b` at `num_ctx=4096` is **2.6 GB**
resident, and the default 131k context was 17 GB before the project bounded it)
and the fact that this 24 GB machine had only **~6 GB available** during the
assessment, and the practical capacity is much lower than “24 GB” suggests.

**Recommendation in one line:** keep the modular monolith and the current
adapters, but before calling multi-session support real, add a **shared ASR model
pool with reference counting + idle eviction + a hard session/concurrency cap**,
a **recording retention/compression guard**, and **Ollama lifecycle governance**
(`keep_alive`, one loaded model, loaded-model reporting). Then fix the estimator
and the event-loop hot paths. Do not split into microservices or add a desktop
shell yet.

### Top findings

| # | Finding | Evidence | Severity | Action |
| --- | --- | --- | --- | --- |
| 1 | Every session owns a private ASR instance; nothing is shared or evicted | `SessionRuntime._build_transcriber`; `RuntimeHub._runtimes`; measured RSS growth and retention | **High** | Shared model pool, refcount, idle TTL, session cap |
| 2 | Raw PCM recording grows linearly and has no retention policy | `recordings.py`; 110 MiB/h/session; 4.2 GiB free | **High** on this machine | Cap size/age, warn at 80 %, optional FLAC/Opus |
| 3 | Ollama memory and model lifecycle are unmanaged by CTRA | 2.6 GB at 4096; 17 GB at default 128k; 10–12 s model swap observed | **High** | `keep_alive`, one model by default, `/api/ps` in diagnostics |
| 4 | Resource estimator is single-stack only | `estimate_stack()` has no session count; macOS GPU memory = total RAM | **Medium** | Add sessions, shared vs per-session, browser/OS reserve |
| 5 | Event loop carries synchronous SQLite, base64 WAV encoding and sequential fan-out | `Store` calls in async paths; `broadcast`; `speech.final` base64 | **Medium** | Offload/batch, per-connection queues, TTS chunking |
| 6 | Whisper's fixed 30 s window and weak German model policy | STT analysis; `base` ~24 % WER German TTS vs 2.4 % `large-v3-turbo` | **Medium** | Parakeet for German; turbo for assist; confidence guard |
| 7 | Browser state grows without bounds | `utterances: [...state.utterances, …]`; 5 Hz `audio.level` events | **Low–Medium** | Cap/ virtualise transcript; throttle hidden tabs |
| 8 | TTS sends one large base64 WAV per reply | 600 chars ≈ 1.8 MiB WAV → 2.4 MiB base64, per client | **Medium** | Sentence chunks + Opus/streaming later |
| 9 | No auth/TLS; loopback-only by design | README, `nginx.conf`, CORS | **Medium if exposed** | Keep loopback; add auth/TLS before LAN/remote |

---

## 2. Tech stack inventory

### 2.1 Runtime and libraries

| Layer | Choice | Version on this machine | Assessment |
| --- | --- | --- | --- |
| OS / hardware | macOS, Apple Silicon | 27.2.1, M3, 24 GB unified | Strong for this workload; Metal handles the LLM |
| Python | CPython | 3.12.16 in `services/core/.venv` | Correct; the old 3.10/onnxruntime issue is gone |
| API | FastAPI | 0.168.0 | Right size; async, typed, small |
| Server | Uvicorn | 0.56.0 | Fine for one process; no worker scaling |
| Validation/config | Pydantic v2 | 2.14.4 | Good; settings are explicit and testable |
| Numerics | NumPy | 2.5.5 | Sufficient for VAD and PCM handling |
| HTTP client | httpx | 0.29.0 | Fine for Ollama streaming |
| STT default | faster-whisper / CTranslate2 | 1.2.1 / 4.9.2 | Mature, CPU int8, no PyTorch |
| STT alternative | sherpa-onnx / ONNX Runtime | 2.0.4 / 1.32.0 | Strong German option; heavy per instance |
| LLM | Ollama | 0.40.22 | Easiest local runtime; external process |
| Storage | SQLite (WAL) | stdlib | Correct for single-user local state |
| Dashboard | React + React Router | 19.3.1 / 7.18.7 | Modern, small dependency surface |
| Build | Vite + TypeScript | 8.4.2 / 5.9.3 | Fast; 505 KB JS / 149 KB gzip production bundle |
| Docs | Docusaurus | 3.10.2 | Fine; static output |
| Marketing | Astro | 7.5.1 | Fine; static output |
| Tests | pytest + Playwright | project pins | Strong: offline mocks, fake microphone |
| Containers | python:3.12-slim + nginx:1.27-alpine | — | Reproducible; two containers, optional Ollama overlay |
| Node tooling | Node / npm / uv | 24.22.1 / 11.19.1 / 0.11.26 | Current; uv lockfile is a real strength |

The base Python environment is deliberately small: FastAPI, Uvicorn, Pydantic,
NumPy and httpx. `faster-whisper` and `sherpa-onnx` are optional extras, and the
mock engines need neither. That is the right packaging decision for an 8–16 GB
target and for CI. On this checkout the core venv with the STT extra is ~290 MB,
`node_modules` is ~810 MB (development only), and the production dashboard build
is ~2.7 MB including the source map (505 KB JS, 149 KB gzip).

### 2.2 Component map

```mermaid
flowchart LR
  subgraph Browser["Browser (dashboard)"]
    MIC[Microphone] --> WORKLET[AudioWorklet<br/>16 kHz mono int16]
    UI[React UI] --> WS
    WORKLET --> WS[WebSocket client]
  end

  subgraph Core["CTRA core process (FastAPI + one event loop)"]
    API[REST + /ws] --> HUB[RuntimeHub<br/>one SessionRuntime per session]
    HUB --> REC[Raw PCM recorder]
    HUB --> SEG[Energy VAD]
    SEG --> Q[Bounded ASR queue<br/>32 segments]
    Q --> ASR[ASR adapter<br/>faster-whisper or sherpa]
    ASR --> DB[(SQLite WAL)]
    ASR --> REASON[Reasoner]
    REASON --> ACT[Action executor]
    REASON --> TTS[TTS adapter]
    TTS --> HUB
  end

  subgraph Host["Host services"]
    OLLAMA[Ollama daemon<br/>model + KV cache]
    VOICE[say / espeak-ng]
  end

  WS --> API
  REASON <-->|HTTP streaming| OLLAMA
  TTS -->|subprocess| VOICE
  REC --> FILES[(data/recordings/*.pcm)]
  DB --> SQLITE[(data/ctra.db)]
```

The important architectural fact is the middle box: **one OS process and one
asyncio event loop orchestrate every session**, while model inference is either
in a thread (faster-whisper/sherpa), an external daemon (Ollama), or a subprocess
(`say`/`espeak`). That is a sensible local-first shape. It also means a blocked
event loop, a model load, or one session’s RSS affects every other session.

### 2.3 Deployment modes

| Mode | What runs | Resource profile | Fit |
| --- | --- | --- | --- |
| `make dev` | Core on :8787 + Vite on :5173 | Lowest latency; dev-only Vite ~50 MB | Development |
| Docker | Core container + nginx dashboard; host Ollama optional | Reproducible; container overhead; model volume | Demos, clean installs |
| Docker + Ollama overlay | Adds Ollama and a model pull | Hermetic but heavier; first run downloads image + model | Air-gapped-ish demos |
| Static docs/marketing | GitHub Pages | No runtime | Docs |

The Docker stack is correctly loopback-only and unauthenticated by design. It is
not a remote deployment story.

---

## 3. Architecture assessment

### 3.1 What is well designed

1. **Clear adapter seams.** `Transcriber`, `Reasoner` and `SpeechSynthesizer`
   protocols keep engines replaceable. The mock engines implement the same
   protocols, so the real segmenter, store, WebSocket schema and action
   executor are exercised in tests.
2. **Degradation is visible, not silent.** ASR/LLM/TTS failures emit status
   events with a reason and swap in the mock engine. The dashboard labels mocks,
   so a failed model cannot masquerade as real inference.
3. **Record before transcribe.** The socket handler appends raw PCM before
   segmentation or ASR. Replay, WAV range serving and multi-model benchmarks are
   properties of captured audio, not of whichever model ran live. This is a
   strong design choice for evaluation and debugging.
4. **Profiles are a real abstraction.** They bundle stack, cadence, context and
   language, are persisted per session, and can be customised without code.
5. **Small dependency surface.** No PyTorch, no vector database, no message
   broker, no Kubernetes. The default install is appropriate for a laptop.
6. **Tests are offline and deterministic.** Mocks plus a fake microphone keep
   CI from downloading models or needing an audio device.
7. **Local security posture is explicit.** Loopback binding, localhost CORS,
   no shell actions, only `note.add`/`task.create`. The v0.1 limitations are
   documented rather than hidden.

### 3.2 Runtime and concurrency model

`RuntimeHub` creates a `SessionRuntime` lazily per session and stores it in
`_runtimes` until the session is deleted or the process shuts down. Each
runtime owns:

- one `EnergySegmenter`;
- one `Transcriber` (lazy model load);
- one `Reasoner` (one `httpx.AsyncClient` to Ollama);
- one `SpeechSynthesizer`;
- one bounded `asyncio.Queue(maxsize=32)` and one ASR worker task;
- one recorder file handle;
- a set of WebSocket connections.

The ASR worker consumes the queue serially. A full queue drops the oldest
segment, which keeps latency bounded at the cost of losing audio. Reasoning is
debounced and cancellable; `reason_now` takes a per-session lock so two passes
cannot interleave. Sends are serialized per connection.

**Where this breaks down:**

- **No sharing.** Two sessions using `base` load two `WhisperModel` instances.
  RSS grows by ~137 MB per extra Whisper session on this machine (weights appear
  to be shared/mapped by the OS, but the instance and workspace are not).
  Parakeet grows by ~753 MB per session.
- **No cap.** `POST /api/sessions` and the WebSocket endpoint will create as many
  runtimes as clients ask for. There is no global ASR semaphore, no max session
  count, and no admission control.
- **No idle eviction.** Closing every socket only flushes the segmenter and marks
  the session idle; the runtime and its model stay resident. Measured RSS is
  unchanged after all sockets close.
- **CPU oversubscription.** CTranslate2 is left at its default thread count; each
  Parakeet instance uses `CTRA_ASR_NUM_THREADS` (default 4). Three Parakeet
  sessions ask for 12 threads on an 8-core machine, while Ollama uses the GPU.
- **Event-loop coupling.** SQLite operations are synchronous (with a global
  `RLock` and a commit per write), `np.frombuffer` and the segmenter run on the
  loop, and `speech.final` base64-encodes a whole WAV on the loop. These are fine
  at one session and become latency spikes at several.
- **Fan-out is sequential.** `broadcast` awaits each connection’s send in turn.
  A slow client, or a 2.4 MiB base64 speech event, delays every other client.

### 3.3 Data and storage model

SQLite in WAL mode holds sessions, utterances, reasoning, actions, artifacts and
benchmarks. The schema is sensible and indexed per session. A single connection
with an `RLock` is appropriate for one process. The weak points are:

- **Per-event commits.** Each utterance, reasoning record and action commits.
  At one session this is negligible; at many sessions it serialises on the lock
  and can block the event loop.
- **Raw PCM files.** `recordings/*.pcm` are append-only, uncompressed, and never
  rotated. At 32 kB/s, one hour is 110 MiB; an 8-hour session is 0.86 GiB.
  Deletion happens with the session, not with an age/size policy.
- **No recording quota or disk-full mode.** If the recorder fails, CTRA disables
  it and keeps transcribing, which is good. But the user is not warned early,
  and SQLite/WAL writes can still fail when the volume is full.
- **Benchmarks load models sequentially and close them**, which is good, but the
  model preview cache (`app.state.preview_transcribers`) never evicts, and the
  live session runtimes never release. Peak memory is therefore “all models that
  have ever been used in this process”, not “one model at a time”.

### 3.4 Failure and degradation model

The fallback chain is one of the project’s best features:

| Failure | Behaviour | Assessment |
| --- | --- | --- |
| `faster-whisper` missing or load fails | Mock ASR + `asr.status` reason | Good |
| `sherpa-onnx` package/model missing | Mock ASR + install hint | Good |
| Ollama unreachable or no model | Mock reasoner + note | Good, but the note says “not running” when the daemon is running with no models |
| TTS binary missing/fails | Mock voice + `tts.status` | Good |
| ASR runtime error | Degrade to mock for that session | Good |
| Recording write fails | Disable recorder, keep pipeline alive | Good |
| Disk full | Not handled as a first-class state | Needs a guard |

Two operational gaps:

1. **First use is not preflighted.** Model download/load happens on the first
   utterance. In the logs, `faster-whisper` still called the Hugging Face API
   even with a local cache, and Parakeet’s first load took ~2.5 s and ~1.1 GB.
   A session can look “ready” and then stall on its first segment.
2. **Offline/air-gapped use is not explicit.** There is no `local_files_only`
   path or “models are ready” preflight, so a cached model can still attempt a
   network metadata request.

### 3.5 Security and operational posture

- **Loopback-only** core and dashboard; CORS restricted to localhost; Docker
  publishes `127.0.0.1` only. This is the right default for an unauthenticated
  app.
- **No auth, no TLS, no multi-tenant isolation.** Do not expose the core or the
  nginx port to a LAN or the internet. The README says this; the architecture
  should enforce it with a bind-address check and a warning if `0.0.0.0` is used.
- **Microphone requires a secure context.** `localhost`/`127.0.0.1` works; a LAN
  IP does not. This is documented and is a real deployment constraint.
- **Action surface is tiny and local.** Only notes/tasks; no shell or network.
  Good.
- **Ollama URL is configurable.** In Docker it must be `host.docker.internal`;
  a host-tuned `.env` can otherwise break it. The `CTRA_DOCKER_OLLAMA_URL`
  separation is a good touch.

### 3.6 Scaling limits (v0.1)

| Limit | Consequence |
| --- | --- |
| Single process, in-memory hub | No horizontal scaling; restart loses active sessions |
| Per-session model instances | RAM grows with sessions; models stay after disconnect |
| No admission control | A user can create more sessions than the machine can serve |
| Raw PCM, no retention | Disk grows linearly; current 4.2 GiB free is the binding constraint |
| Synchronous SQLite + base64 on loop | Latency spikes under concurrent sessions or large TTS |
| No partial transcripts / diarization | Product limits, not hardware limits |
| No auth/TLS | Local-only in practice |

---

## 4. Hardware resource usage

### 4.1 This machine, at assessment time

| Component | Value |
| --- | --- |
| CPU | Apple M3, 8 cores (4 performance + 4 efficiency) |
| GPU | Apple M3, 10 cores, Metal |
| Memory | 24 GB unified |
| Disk | 926 GiB SSD, **4.2 GiB free**, 100 % reported by `df` |
| OS | macOS 27.2.1 (Darwin 27.2.0, arm64) |
| Python | 3.12.16 in the core venv |
| Node / npm / uv | 24.22.1 / 11.19.1 / 0.11.26 |
| Ollama | 0.40.22 |

The earlier [`HARDWARE_ANALYSIS.md`](HARDWARE_ANALYSIS.md) measured ~16 GB free.
By this assessment the same machine had **4.2 GiB free** because model caches
grew: Hugging Face cache **6.6 GB**, Ollama models **7.9 GB**, Parakeet
**640 MB**, ASR fixtures **63 MB**. The machine is no longer “24 GB and 16 GB
free”; it is “24 GB with ~6 GB available and 4 GB of disk”.

### 4.2 Measured footprints

**Core process, real ASR, mock LLM/TTS** (probe WAV ~5 s, one session per row):

| Engine / model | Baseline | After 1st session | Each extra session | 4 sessions | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| Mock | 65.7 MB | 66.3 MB | +0.3 MB | 66.6 MB | No model |
| faster-whisper `base` | 65.7 MB | 512.3 MB | +136–138 MB | **923.6 MB** | First session includes ~447 MB model load |
| sherpa-onnx Parakeet TDT v3 | 65.7 MB | 1,197.9 MB | +753 MB | ~3.5 GB (extrapolated) | First session ~1.13 GB; ONNX copies/workspace |

RSS is measured with `ps` and retained after all WebSockets close. The marginal
Whisper delta is smaller than the 145 MB model file, consistent with shared/mapped
weight pages; the Parakeet delta is larger than its 640 MB file, consistent with
per-instance ONNX weights/workspace. Treat these as architecture evidence, not
a model-size table.

**Post-PR #9 (same probe, shared pool + MPS):** four Whisper `base` sessions
retained **288 MB** (baseline 66 MB; first session +216 MB, later sessions
+0–6 MB) with ASR around 366–390 ms per 5 s probe. Two Parakeet sessions retained
**1.25 GB** (first +1.13 GB, second +48 MB), with ASR 143 ms warm. This is the
pool working as intended; the pre-PR table above remains the “before” evidence.

**Ollama** (measured through `/api/chat`, `num_ctx=4096`, warm):

| Model | Disk | Ollama `/api/ps` | Generation | Notes |
| --- | ---: | ---: | ---: | --- |
| `llama3.2:3b` Q4 | 1.9 GB | **2.4–2.6 GB** | **30–38 tok/s** | Default; load a few seconds when warm, 12 s+ when swapping |
| `gemma4:e4b-it-qat` | 6.1 GB | 0.30 GB reported | ~26 tok/s | Reported memory is implausible for a 6.1 GB checkpoint; measure the system, not `/api/ps` |
| `gemma3:12b` (not installed) | 8.1 GB | ~10.3 GB plan @4k | slower | 24 GB only; assist profile |

Context is the biggest LLM lever: the earlier analysis measured **17 GB** at
Ollama’s 131k default, **3.1 GB** at 8192 and **2.6 GB** at 4096 for the same
3B model. CTRA now sends `num_ctx` (default 4096), which is the single most
important fix already in the code.

**Disk and network per session**:

| Quantity | Value |
| --- | ---: |
| Upstream audio | 32,000 B/s = 31.25 KiB/s ≈ 0.26 Mbit/s |
| Recording per minute | 1.8 MiB |
| Recording per hour | **109.9 MiB** |
| Recording per 8-hour session | **0.86 GiB** |
| Recording per day | 2.57 GiB |
| Backlog queue max (32 × 15 s) | **14.6 MiB** per session |
| TTS 600 chars (~43 s) | 1.8 MiB WAV → **2.4 MiB base64** per event |

The queue bound is a deliberate latency/robustness trade-off: it can hold up to
8 minutes of audio per session, which is 14.6 MiB, before dropping the oldest
segment.

### 4.3 Three scaling laws

1. **ASR RSS grows with open sessions, not with audio throughput — unless models
   are pooled.** Pre-PR: `RSS ≈ core + first_model_load + (sessions − 1) ×
   workspace` (~66 MB + 447 MB + (N−1) × 137 MB for Whisper `base`; ~66 MB +
   1.13 GB + (N−1) × 753 MB for Parakeet). Post-PR #9, the shared pool keeps one
   model per engine/model/device and adds only small per-session growth.
2. **LLM memory is shared per Ollama model, not per session — until the model
   changes.** Ollama holds the weights + KV cache once. Two sessions using
   `llama3.2:3b` do not double the 2.6 GB. Two sessions using *different* models
   can force a swap (10–12 s observed), which is much worse than sharing.
3. **Disk grows linearly with recorded time and session count.**
   `bytes = 32,000 × seconds × sessions`.
   There is no compression, rotation or quota today.

### 4.4 Bottleneck ranking on this machine

| Rank | Bottleneck | Evidence | Severity | Fix |
| --- | --- | --- | --- | --- |
| 1 | Free disk | 4.2 GiB free; 110 MiB/h/session | **Critical** | Retention, compression, quota, warning |
| 2 | Per-session ASR models | 4 Whisper sessions 924 MB; 2 Parakeet 1.95 GB | **High** | Shared pool, cap, idle eviction |
| 3 | Unmanaged Ollama memory/model swaps | 2.6 GB per model; 17 GB at 128k; 10–12 s swap | **High** | `keep_alive`, one model, `/api/ps` |
| 4 | Available RAM is only ~6 GB | `vm_stat`; Chrome + opencode + Ollama already resident | **High** | Admission control and honest estimator |
| 5 | CPU thread oversubscription | 4 threads per Parakeet instance × sessions; Whisper default | **Medium** | Global semaphore/thread budget |
| 6 | Event-loop stalls | SQLite, base64, sequential broadcast | **Medium** | Offload/batch/queue |
| 7 | Model load on first use | Parakeet 2.5 s; HF API call even with cache | **Medium** | Preflight/prewarm, `local_files_only` |
| 8 | Browser growth | Unbounded arrays; 5 Hz level events | **Low–Medium** | Cap/virtualise/throttle |
| 9 | TTS message size | 2.4 MiB base64 per 600 chars/client | **Medium** | Chunk/Opus |

---

## 5. Alternatives

The right question is not “which model is best?” but “which combination keeps
the local-first contract while fitting the machine and the user’s session
model?” The tables below score fit for CTRA, not generic benchmark quality
(5 = best).

### 5.1 Architecture alternatives

| Option | What changes | Pros | Cons | Verdict |
| --- | --- | --- | --- | --- |
| **Modular monolith (today)** | One process, adapters, external Ollama | Simplest; lowest overhead; easy tests | Shared event loop; per-session models; no isolation | **Keep** |
| **Monolith + shared model pool** | Refcounted ASR models, idle TTL, session cap, global ASR semaphore | Fixes the measured RSS growth; no new services; small change | Requires lifecycle/refcount code and tests | **Do now** |
| **Core + ASR worker sidecar** | Separate process for ASR, IPC/queue | Crash isolation; independent CPU/memory; can restart | Packaging, IPC, duplicate model memory unless carefully shared | **Later**, if multi-user/remote |
| **Core + LLM sidecar** | Already effectively done (Ollama) | Isolation; model lifecycle external | Another process to manage; memory not visible to CTRA | Keep Ollama, add governance |
| **Desktop shell (Tauri/Electron)** | Bundle core + dashboard, native mic | Best UX, offline install, permissions | Packaging, signing, size; Electron adds RAM | **Later** |
| **Server / multi-tenant** | Auth, Postgres, object storage, GPU workers | Scales beyond one machine | Breaks local-first; security/complexity | **Not now** |
| **Embedded appliance** | Pi/Jetson + small models | Dedicated device | Performance and thermal limits | **Not now** |

**Recommendation:** implement the shared pool inside the monolith first. It is
the smallest change that fixes the measured problem. Split only when a second
user or a remote client is a real requirement.

### 5.2 LLM runtime and model alternatives

| Option | Memory @4k | Speed on this M3 | Pros | Cons | Fit |
| --- | ---: | ---: | --- | --- | ---: |
| **Ollama + llama3.2:3b (today)** | 2.4–2.6 GB | 30–38 tok/s | Easiest; Metal; good enough | External lifecycle; model swaps | **5** |
| Ollama + llama3.2:1b | ~0.9 GB | faster | Fits 8 GB; low latency | Weaker reasoning/actions | 4 |
| Ollama + qwen2.5:7b | ~6 GB | slower | Better reasoning | 16 GB minimum; not realtime | 4 (assist) |
| Ollama + gemma3:12b | ~10 GB | slow | Best local quality | 24 GB only; on-demand | 3 (assist) |
| Ollama + gemma4:e4b QAT | 6.1 GB disk | ~26 tok/s | Multilingual/vision/audio capabilities | Memory accounting unclear; heavy disk | 3 |
| llama.cpp server | similar | similar | More control (mmap, threads, context, no daemon) | Build/config; no Ollama model registry | 4 |
| MLX-LM | similar/faster on Mac | potentially faster | Apple-native, unified memory | macOS-only; less mature server | 3 (Mac quality) |
| vLLM/TGI | GPU-class | — | Throughput | Not for Mac/CPU; overkill | 1 |
| Cloud (opt-in) | 0 local | network | Removes local RAM/GPU | Breaks local-first; privacy | 2 |

**Recommendation:** keep Ollama as the default. Add a `low-memory` profile with
`llama3.2:1b`, keep 7B/12B for `assist`, and govern one loaded model at a time.
Evaluate MLX-LM only if 7B realtime becomes a product goal on Apple Silicon.

### 5.3 STT alternatives

| Option | Disk | RSS / session | Latency | German | Fit |
| --- | ---: | ---: | ---: | --- | ---: |
| **faster-whisper base (today)** | 145 MB | 137 MB marginal; 447 MB first | 0.6–1.1 s / 5–20 s | weak (~24 % WER TTS) | **4** |
| faster-whisper small | 484 MB | ~650 MB plan | ~3 s / 20 s | still weak | 3 |
| faster-whisper large-v3-turbo | 1.5 GB | 3–5 GB plan | ~16 s / 20 s CPU | strong (~2.4 %) | 3 (assist only) |
| **Parakeet TDT v3 / sherpa** | 640 MB | 1.1 GB first; +753 MB/session pre-pool | 0.9–1.6 s / 5 s | strong | **5 (German), 2 (multi-session pre-pool)** |
| **Apple SpeechAnalyzer (macOS 27+)** | 0 app disk; system asset | **~68 MB core RSS** | **p95 367 ms; 16.3% WER ten fixtures** | supported (`de-DE`), fixed locale | **5 (macOS English), 4 (German)** |
| whisper.cpp + Metal | 145 MB+ | lower than CTranslate2 | fast | same as Whisper | 4 (runtime alternative) |
| MLX Whisper | 145 MB+ | unified memory | fast on Mac | same as Whisper | 3 (Mac only) |
| Moonshine v2 | small | small | streaming | good | 4 (future) |
| Cloud STT | 0 | 0 | network | strong | 1 (opt-in only) |

**Recommendation:** keep `faster-whisper` as the default for auto-language and
cross-platform use. On macOS 27+, offer Apple Speech as the fastest English
option (opt-in profile) and Parakeet for German/cross-platform; the shared pool
now makes Parakeet’s memory acceptable. Add `large-v3-turbo` to the assist
catalogue (it is missing from `ASR_MODEL_CHOICES`), and do not put `medium` in a
realtime profile.

### 5.4 TTS alternatives

| Option | Persistent RAM | Quality | German | Fit |
| --- | ---: | --- | --- | ---: |
| **`say` (macOS, today)** | ~0 | good (enhanced voices better) | yes | **5 (Mac)** |
| `espeak-ng` (Linux/Docker) | ~0 | robotic | yes | 3 |
| **Piper** | ~50–100 MB | good neural | yes | **5 (next)** |
| Kokoro | ~100–300 MB | good | weak | 3 |
| Supertonic 3 | ~100–300 MB | good | yes | 4 |
| Qwen3-TTS | 1–2 GB+ | very good | yes | 2 (GPU) |
| Browser Web Speech | 0 server | variable | variable | 3 (zero install) |
| Cloud TTS | 0 | excellent | excellent | 1 (opt-in) |

**Recommendation:** keep `say` for macOS and `espeak` as the Linux fallback.
Add Piper as the first neural engine (separate process, CPU ONNX), then
sentence-level chunking before any cloud/hosted option.

### 5.5 VAD, transport and storage alternatives

| Area | Today | Alternative | Trade-off | Verdict |
| --- | --- | --- | --- | --- |
| VAD | Energy RMS + pre-roll/hangover | Silero VAD (ONNX, ~1–2 MB) | More robust to noise; extra CPU/model | Add optional |
| Transport | WebSocket + raw PCM | WebRTC + Opus | 8–16 kbit/s, echo cancellation, jitter buffer; much more complexity | Only for remote |
| Recording | Raw PCM | FLAC/Opus | 2–10× smaller; encode CPU; seek/range handling | Add optional |
| Metadata | SQLite | Postgres/DuckDB | Multi-user/analytics; overkill locally | Keep SQLite |
| Model delivery | Runtime download | Preflight + `local_files_only` | Predictable offline; one-time setup step | Add |
| Orchestration | In-process | Queue (Redis/NATS) | Multi-worker; violates local-first simplicity | Not now |

### 5.6 Hardware and deployment alternatives

| Target | Realistic stack | Notes |
| --- | --- | --- |
| 8 GB laptop, CPU only | tiny/base + 1B LLM @2k, or capture-only | Mock reasoning if 3B is too tight; 1 session |
| 16 GB laptop | base + 3B @4k, 1–2 sessions | Comfortable single-user; Parakeet one session |
| **24 GB Apple Silicon (this machine)** | base + 3B @4k, 2–3 sessions; Parakeet 1–2 | Disk is the binding constraint, not RAM |
| 32 GB+ Apple Silicon | base/small + 7B @4k, 3–4 sessions | Better quality; still CPU/disk bound |
| x86 with AVX2, no GPU | tiny/base + 3B CPU | LLM much slower; use capture/assist |
| Discrete NVIDIA GPU | base + 7B/12B | Fast LLM; power/heat; not the local-first default |
| Raspberry Pi 5 / Jetson | tiny + 1B, or capture-only | Pi is not a realtime 3B target; Jetson is plausible but niche |

**Recommendation:** document explicit tiers (8/16/24/32 GB) and make the
dashboard refuse or warn when a selected stack exceeds the current available
memory/disk. The current “comfortable” verdict is too optimistic for
multi-session use.

---

## 6. Recommendations

### P0 — before calling multi-session support real

1. **Shared ASR model pool with lifecycle.**
   - Add `ModelPool` owned by `RuntimeHub`; key by
     `(engine, model, device, compute_type, num_threads)`.
   - `SessionRuntime` borrows a transcriber; `close` releases it.
   - Reference count + idle TTL + LRU eviction; unload on last release.
   - One async lock/semaphore per key so concurrent sessions do not run the same
     model concurrently unless explicitly allowed.
   - Add `CTRA_MAX_SESSIONS`, `CTRA_MODEL_IDLE_S`, `CTRA_ASR_CONCURRENCY`.
   - Acceptance: 4 Whisper sessions stay below ~2× a single model’s RSS; 2
     Parakeet sessions stay below ~2.5 GB; RSS drops after idle TTL.
2. **Recording guard.**
   - `CTRA_RECORDING_MAX_GB` (default e.g. 2 GB) and optional max age.
   - Warn at 80 %, emit a `warning` event, stop recording cleanly at 100 %.
   - Add FLAC/Opus as an optional encoder behind a setting; keep raw PCM as the
     benchmark/debug default.
   - Acceptance: an 8-hour session cannot silently fill the volume; the UI shows
     “recording budget” next to free disk.
3. **Ollama governance.**
   - Send `keep_alive` (configurable, default e.g. `30m`).
   - Document `OLLAMA_MAX_LOADED_MODELS=1` for 8–16 GB machines.
   - Poll `/api/ps` and expose loaded models, context, size and swap state in
     `/api/system` and the Resources page.
   - Avoid different LLM models across concurrent sessions; profile defaults
     should prefer one family.
   - Make `num_ctx` a profile/session field instead of only a process-wide
     `CTRA_LLM_NUM_CTX`, so a 1B low-memory profile can use 2048 while a 7B
     assist profile uses 8192.
   - Acceptance: switching models is visible before it happens; no silent 12 s
     stall during a live session.
4. **Honest resource estimator.**
   - Add `sessions`, `os_reserve`, `browser_ram` and a shared/per-session split.
   - Formula:
     `total ≈ core + first_ASR_load + (N−1)×ASR_workspace + shared_LLM + N×browser + OS`.
   - Use measured marginal values for Whisper/Parakeet; do not add LLM weights
     per session.
   - Include recording disk hours in the verdict.
   - Acceptance: estimator agrees with `assess_runtime_memory.py` within a
     reasonable tolerance for 1/2/4 sessions.

### Target runtime shape (v0.2)

```mermaid
flowchart LR
  A[Session A] --> P[ModelPool<br/>key: engine + model + device]
  B[Session B] --> P
  C[Session C] --> P
  P --> W[One Whisper/sherpa instance<br/>refcount + idle TTL]
  A --> O[(One Ollama model<br/>shared KV cache)]
  B --> O
  C --> O
  A --> Q[Own audio queue<br/>own browser tab]
  B --> Q
  C --> Q
```

A small implementation path:

```python
# RuntimeHub
lease = await self.models.acquire(engine="faster-whisper", model="base")
runtime = SessionRuntime(..., transcriber=lease.transcriber)
# on session close
await lease.release()          # refcount--, unload at zero
# background
await self.models.evict_idle(ttl_seconds=300)
```

The pool must still serialize or bound concurrent decodes of one model; sharing
an instance does not make CTranslate2/ONNX thread-safe for arbitrary parallel
calls. Start with one decode per model and a small global semaphore, then measure
whether a second instance is worth the RAM.

### P1 — performance and quality

5. **Event-loop hygiene.**
   - Move SQLite writes to a dedicated writer thread or `asyncio.to_thread`;
     batch commits where possible.
   - Base64-encode TTS WAVs off-loop and stream in chunks; cap message size.
   - Batch/throttle `reasoning.delta` and `audio.level` events.
   - Give each connection a bounded send queue with an explicit drop policy.
6. **Browser memory and rendering.**
   - Cap stored utterances/reasoning (e.g. last 500/50) or virtualise the
     transcript.
   - Throttle level updates when the tab is hidden; avoid re-rendering the whole
     page for each 5 Hz event.
7. **ASR quality/latency.**
   - Preflight/prewarm the selected model; support `local_files_only`.
   - Add Silero VAD as an optional pre-segmenter.
   - Add a confidence/hallucination guard using `no_speech_prob`,
     `avg_logprob` and compression ratio.
   - Add `large-v3-turbo` to the catalogue and use it only in assist profiles.
   - Use Parakeet for German once the pool exists; do not run multiple Parakeet
     instances on 8–16 GB.
8. **Observability.**
   - New `/api/diagnostics`: core RSS, model instances, queue depth, dropped
     segments, loaded Ollama models, disk free, recording size, active sessions.
   - Log model load/unload with duration and RSS; log queue drops with session id.
9. **Admission control.**
   - Reject or degrade new sessions when `CTRA_MAX_SESSIONS` or available
     memory/disk is exceeded; tell the user which limit was hit.

### P2 — later, only with a product reason

10. Separate ASR worker/sidecar for multi-user or crash isolation.
11. Desktop shell (Tauri/Electron) for one-click install and mic permissions.
12. WebRTC/Opus for remote or mobile clients.
13. Diarization, partial transcripts, wake word.
14. Cloud STT/LLM/TTS as explicit, off-by-default opt-ins with redaction and
    audit.

### Explicitly do not

- Add PyTorch or a multi-GB model to the base install.
- Keep per-session model instances and call the app “multi-session”.
- Use Ollama’s default 131k context for a 3B model.
- Store raw PCM forever or assume disk is free.
- Make cloud a silent `auto` fallback.
- Run multiple different Ollama models concurrently on an 8–16 GB machine.
- Split into microservices before the monolith’s lifecycle is correct.

---

## 7. Capacity cheat sheet

Assumes one shared Ollama model, the core overhead measured here, and the
current 4.2 GiB free disk. “Session” means an open CTRA session with live audio.

| Machine / stack | 1 session | 2 sessions | 3 sessions | Verdict |
| --- | --- | --- | --- | --- |
| 8 GB, mock/mock | ✅ | ✅ | ✅ | Tests/demos only |
| 8 GB, base + 3B @4k | ⚠️ tight | ❌ | ❌ | Use 1B/2k or capture-only |
| 16 GB, base + 3B @4k | ✅ | ✅ | ⚠️ | Good single-user |
| 16 GB, Parakeet + 3B | ✅ | ⚠️ | ❌ | One Parakeet session |
| 24 GB, base + 3B @4k | ✅ | ✅ | ✅ (RAM) | Disk is the limit |
| 24 GB, Parakeet + 3B | ✅ | ⚠️ | ❌ (RAM) | One or two, not three |
| 24 GB, base + 7B @4k | ✅ | ⚠️ | ❌ | Assist/review |
| 32 GB, base + 7B @4k | ✅ | ✅ | ⚠️ | Better quality |

Recording disk (raw PCM):

| Duration | 1 session | 2 sessions | 3 sessions |
| --- | ---: | ---: | ---: |
| 1 h | 110 MiB | 220 MiB | 330 MiB |
| 4 h | 0.43 GiB | 0.86 GiB | 1.29 GiB |
| 8 h | 0.86 GiB | 1.72 GiB | **2.57 GiB** |
| 24 h | 2.57 GiB | 5.15 GiB | 7.72 GiB |

With 4.2 GiB free and a 1 GiB reserve, the current machine can record roughly
**25 hours of one session** or **8 hours of three sessions** before the volume is
full. That is the most urgent capacity fact in this report.

Detailed formulas and raw measurements: [`RESOURCE_USAGE_AND_CAPACITY.md`](RESOURCE_USAGE_AND_CAPACITY.md).

---

## 8. Open questions and measurement gaps

1. **Whisper small/medium marginal RSS** was not measured; only `base` and
   Parakeet were. The estimator’s 650 MB/2.6 GB plan values are conservative.
2. **Browser memory for long sessions** was not measured. The unbounded arrays
   are a code-level risk; a 1-hour transcript test would quantify it.
3. **Docker image size and VM overhead** were not measured. The Docker path is
   reproducible but not free; measure on the target machine.
4. **Multi-session accuracy/latency under load** was measured only with mock
   LLM/TTS. Real Ollama concurrency and model swaps need a dedicated test.
5. **Thermal throttling** on a MacBook Air during a long 3-session run is not
   measured; sustained LLM + ASR may reduce tok/s.
6. **Parakeet German accuracy** on the TRA-3 fixtures is still the deciding
   number; the memory cost is now known, the WER comparison is not.
7. **Disk I/O with three concurrent recorders** is probably fine at 96 kB/s
   total, but APFS pressure/full-disk behaviour should be tested.
8. **`say`/`espeak` latency/quality** on this machine is covered qualitatively
   in `TTS_ANALYSIS.md`; a blind German listen test is still missing.

---

## 9. Appendix — reproduction

```bash
# Mock baseline and real ASR scaling (starts its own core, temp data dir)
make assess-runtime
uv run --project services/core python services/core/scripts/assess_runtime_memory.py \
  --engine faster-whisper --model base --sessions 4
uv run --project services/core python services/core/scripts/assess_runtime_memory.py \
  --engine sherpa-onnx --model parakeet-tdt-0.6b-v3 --sessions 2

# Ollama load/memory/speed at CTRA's context
make assess-ollama
uv run --project services/core python services/core/scripts/assess_ollama.py \
  --models llama3.2:3b gemma4:e4b-it-qat --num-ctx 4096

# Audio, queue, TTS and disk budget arithmetic
make assess-capacity
uv run --project services/core python services/core/scripts/assess_capacity.py \
  --sessions 3 --hours 8 --asr-model base --llm-model llama3.2:3b --num-ctx 4096
```

Script usage and caveats: [`services/core/scripts/README.md`](services/core/scripts/README.md).

**Code references**

- `services/core/src/ctra/runtime.py` — `SessionRuntime`, `RuntimeHub`, queues,
  reasoning cadence, TTS generations, broadcast.
- `services/core/src/ctra/engines.py` — detection, fallbacks, factories.
- `services/core/src/ctra/resources.py` — footprints, estimator, catalog.
- `services/core/src/ctra/recordings.py` — raw PCM, WAV ranges, recorder.
- `services/core/src/ctra/store.py` — SQLite schema, WAL, lock, commits.
- `services/core/src/ctra/benchmark.py` — replay, WER, latency percentiles.
- `services/core/src/ctra/audio/segmenter.py` — energy VAD, pre-roll, hangover.
- `apps/dashboard/src/lib/useSession.ts` — reducer and unbounded state.
- `apps/dashboard/src/lib/audio.ts`, `apps/dashboard/public/pcm-worklet.js` —
  browser capture and resampling.
- `docker-compose.yml`, `apps/dashboard/nginx.conf` — deployment and proxy.
