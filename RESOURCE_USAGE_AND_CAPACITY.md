# CTRA — Resource Usage & Capacity Analysis

**Date:** 13 December 2026  
**Scope:** measured memory, disk, CPU/GPU and network behaviour of CTRA v0.1, with capacity formulas and alternative stacks  
**Machine:** Apple M3 MacBook Air, 8 CPU cores, 10-core GPU, 24 GB unified memory, macOS 27.2.1  
**Scripts:** [`services/core/scripts/assess_runtime_memory.py`](services/core/scripts/assess_runtime_memory.py),
[`assess_ollama.py`](services/core/scripts/assess_ollama.py),
[`assess_capacity.py`](services/core/scripts/assess_capacity.py)  
**Companion report:** [`TECH_STACK_ARCHITECTURE_REPORT.md`](TECH_STACK_ARCHITECTURE_REPORT.md)

This file is the evidence behind the resource claims in the architecture report.
It is deliberately narrow: it measures the runtime that exists today and turns
those numbers into capacity arithmetic. Model accuracy and quality alternatives
are covered in [`STT_ANALYSIS.md`](STT_ANALYSIS.md) and
[`TTS_ANALYSIS.md`](TTS_ANALYSIS.md).

> **PR #9 update:** `origin/main` now ships a shared, ref-counted ASR pool with
> idle eviction. The per-session RSS tables below describe the pre-PR/local
> branch, where every session owns a model; they remain useful as the “before”
> measurement. After integration, re-run `make assess-runtime` and expect roughly
> one shared model instead of N. The disk and queue arithmetic is unchanged.

---

## 1. Method and caveats

### What was measured

| Measurement | Method |
| --- | --- |
| Core process memory | `ps -o rss=` on the Uvicorn process while a real `SessionRuntime` transcribed a probe WAV |
| Multi-session scaling | One isolated core, N sessions created through `POST /api/sessions`, each streamed through the real `/ws/{session}` endpoint |
| ASR latency | `utterance.latency_ms` recorded by the runtime (includes first-use model load on session 1) |
| Ollama memory | `/api/ps` after a `/api/chat` request, plus `ps` for whole-process context |
| Ollama speed | `/api/chat` with `stream=false`, `num_ctx=4096`, `num_predict=16–64` |
| Disk/network | Arithmetic from the runtime constants (16 kHz mono int16, 100 ms chunks, 32-segment queue) |
| Current machine state | `sysctl`, `vm_stat`, `df`, `ps`, `du` |

The runtime probe uses **mock LLM/TTS** so the only variable is ASR. The Ollama
probe uses the real daemon. The two were measured separately unless stated.

### Caveats

1. **RSS is not a model-size table.** macOS shares mapped pages between processes
   and instances. Whisper’s marginal RSS is *smaller* than its 145 MB file
   because the OS can share weight pages; Parakeet’s is *larger* than its 640 MB
   file because ONNX Runtime materialises per-instance buffers.
2. **One run, one probe WAV (~5 s).** Absolute ASR latency depends on clip
   length and content. The multi-session deltas were stable across runs; the
   first session always includes the model load.
3. **The machine was not idle.** Chrome, opencode, Ollama and a dev server were
   resident. This is realistic for a developer laptop but means “available RAM”
   is lower than a fresh boot.
4. **Ollama’s `/api/ps` memory is implementation-specific.** For `llama3.2:3b`
   it matches expectations (2.4–2.6 GB at 4096). For `gemma4:e4b-it-qat` it
   reported 0.30 GB for a 6.1 GB checkpoint, which is not a usable capacity
   number. Use whole-system measurements for that model.
5. **Cold vs warm matters.** Model load can be milliseconds (page cache) or tens
   of seconds (first load/swap). The tables say which.

---

## 2. Machine baseline

| Component | Value |
| --- | --- |
| Model | MacBook Air (Apple M3) |
| CPU | 8 cores: 4 performance + 4 efficiency |
| GPU | 10 cores, Metal |
| Memory | 24 GB unified (25,769,803,776 bytes) |
| Disk | 926 GiB SSD, **4.2 GiB free**, 100 % reported by `df` |
| OS | macOS 27.2.1 (Darwin 27.2.0, arm64) |
| Python | 3.12.16 (`services/core/.venv`) |
| Node / npm / uv | 24.22.1 / 11.19.1 / 0.11.26 |
| Ollama | 0.40.22 |
| Installed models | `llama3.2:3b` (1.9 GB), `gemma4:e4b-it-qat` (6.1 GB) |
| ASR models | Whisper tiny/base/small/medium/large-v3/turbo in HF cache; Parakeet 640 MB |

### Current memory and disk pressure

`vm_stat` during the assessment (16,384-byte pages):

| Pages | Count | Approx. |
| --- | ---: | ---: |
| Free | 87,839 | 1.34 GiB |
| Inactive | 284,584 | 4.34 GiB |
| Speculative | 3,526 | 0.05 GiB |
| Purgeable | 9,301 | 0.14 GiB |
| **Available (sum)** | **385,250** | **~5.9 GiB** |

So the machine has 24 GB total but only **~6 GiB available** with the current
desktop, browser, editor and Ollama processes. `ps` showed `llama-server`
processes at ~3.9 GB and ~2.4 GB RSS, Chrome at ~1 GB, and opencode sessions at
several hundred MB each. This is why a stack that “fits in 24 GB” can still
swap or fail to load a second Parakeet instance.

Disk caches:

| Item | Size |
| --- | ---: |
| Hugging Face cache (`~/.cache/huggingface`) | 6.6 GB |
| Ollama models (`~/.ollama/models`) | 7.9 GB |
| Parakeet model (`data/models/...`) | 640 MB |
| ASR fixtures (`data/fixtures`) | 63 MB |
| Recordings (`data/recordings`) | 8.8 MB |
| SQLite (`data/ctra.db` + WAL) | ~0.2 MB |

The earlier [`HARDWARE_ANALYSIS.md`](HARDWARE_ANALYSIS.md) had ~16 GB free. Model
downloads and caches consumed that headroom; the current 4.2 GiB is the binding
constraint for this project on this machine.

---

## 3. Measured ASR scaling

### 3.1 Raw results

**Mock engine** (no model; 2 sessions):

```text
baseline 65.7 MB -> retained 66.6 MB
session 1: 66.3 MB (+0.6 MB), ASR 10 ms
session 2: 66.6 MB (+0.3 MB), ASR 10 ms
```

**faster-whisper `base`** (4 sessions, ~5 s probe WAV):

```text
baseline 65.7 MB -> retained 923.6 MB
session 1: 512.3 MB (+446.6 MB), ASR 1060 ms
session 2: 648.7 MB (+136.4 MB), ASR  844 ms
session 3: 786.9 MB (+138.2 MB), ASR  852 ms
session 4: 923.6 MB (+136.7 MB), ASR  863 ms
```

**sherpa-onnx Parakeet TDT v3** (2 sessions, ~5 s probe WAV):

```text
baseline 65.7 MB -> retained 1950.6 MB
session 1: 1197.9 MB (+1132.2 MB), ASR 1597 ms
session 2: 1950.6 MB (+ 752.7 MB), ASR  932 ms
```

A separate 3-session Parakeet run reached **2,684 MB** after the third session.

### 3.2 Post-PR #9 measurement

The same probe on the merged PR #9 code (shared pool, MPS auto, conditional
word timestamps) with four Whisper sessions:

```text
engine=faster-whisper model=base sessions=4
baseline 66.0 MB -> retained 288.2 MB
session 1: 282.2 MB (+216.2 MB), ASR 937 ms
session 2: 288.1 MB (+  5.9 MB), ASR 367 ms
session 3: 288.2 MB (+  0.1 MB), ASR 390 ms
session 4: 288.2 MB (+  0.0 MB), ASR 366 ms
```

Two Parakeet sessions:

```text
engine=sherpa-onnx model=parakeet-tdt-0.6b-v3 sessions=2
baseline 66.1 MB -> retained 1246.2 MB
session 1: 1198.3 MB (+1132.2 MB), ASR 1630 ms
session 2: 1246.2 MB (+  47.9 MB), ASR  143 ms
```

This is the intended pool behaviour: **one model, small per-session growth**.
The retained RSS stays until the idle TTL (`CTRA_MODEL_IDLE_S=300` by default);
after eviction it should return to roughly the baseline. The pre-PR tables below
remain the “before” measurement and explain why the pool matters.

### 3.3 Pre-PR interpretation

| Engine | First session | Marginal per extra session | 4-session estimate | Retained after close |
| --- | ---: | ---: | ---: | ---: |
| Mock | +0.6 MB | +0.3 MB | ~67 MB | ~67 MB |
| Whisper `base` | +447 MB | +137 MB | **924 MB** | **924 MB** |
| Parakeet TDT v3 | +1,132 MB | +753 MB | **~3.5 GB** | **1.95 GB for 2; ~2.7 GB for 3** |

The first session includes the lazy model load. The important number for
capacity planning is the **marginal** cost, and the fact that **RSS does not drop
after all WebSockets close**. `RuntimeHub` keeps every `SessionRuntime` in
`_runtimes`; only deleting the session or shutting down the process releases it.

Whisper’s 137 MB marginal is consistent with shared/mapped weights plus a
per-instance workspace. Parakeet’s 753 MB marginal is consistent with ONNX
Runtime copying weights and allocating its own arenas per recogniser. If the
goal is several concurrent sessions, Whisper is the cheaper resident engine;
Parakeet’s advantage is German accuracy, not memory.

### 3.4 CPU behaviour

- Faster-whisper runs in a worker thread via `asyncio.to_thread`; CTranslate2 is
  left at its default thread count. There is no global CPU budget in CTRA.
- Parakeet uses `CTRA_ASR_NUM_THREADS` (default 4) per instance. Two instances
  ask for 8 threads; three ask for 12 on an 8-core machine.
- Ollama uses Metal and is effectively a separate GPU workload. It still shares
  unified memory with the CPU model workspaces and the OS.
- The 5 s probe is too short for a throughput benchmark; use
  `make eval-asr` for accuracy/latency over 45 s fixtures. The earlier
  `HARDWARE_ANALYSIS.md` measured `base` at ~0.6 s for 20.8 s audio warm
  (RTF ~0.03), and `small` at ~3.1 s (RTF ~0.15).

---

## 4. Measured LLM behaviour

### 4.1 Load, memory and generation

Measured through `/api/chat`, `num_ctx=4096`, warm:

| Model | Disk | Ollama `/api/ps` | Load | Prompt eval | Generation | Wall (16–32 tokens) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `llama3.2:3b` | 1.9 GB | **2.39 GiB** (2.6 GB) | 0.001–2.3 s warm; 12.4 s after swap | 0.04 s | **36.8–38.6 tok/s** | 0.46–0.93 s |
| `gemma4:e4b-it-qat` | 6.1 GB | 0.30 GB reported (not credible) | 0.001 s warm; 10.3 s cold | 0.07 s | **26.2 tok/s** | 1.30 s |

The earlier `HARDWARE_ANALYSIS.md` measured `llama3.2:3b` at **33.3 tok/s** and
a **1.04 s warm TTFT** through the exact CTRA prompt (331 tokens, 80-word
limit). The current range is consistent with a busier machine.

### 4.2 Context is the main memory lever

Same model, measured previously:

| `num_ctx` | Ollama-reported size | Speed |
| ---: | ---: | ---: |
| **131,072** (Ollama default) | **17 GB** | 33.3 tok/s |
| 8,192 | 3.1 GB | 28.7 tok/s |
| **4,096** (CTRA default) | **2.6 GB** | 30.4 tok/s |

CTRA sends `num_ctx` in `OllamaReasoner.stream_chat`, so the 17 GB default is
avoided. This is the most important LLM resource fix already in the code.

### 4.3 Model swapping

Ollama keeps models loaded according to its own policy and `keep_alive`. In the
measurement, loading `gemma4:e4b-it-qat` took **10.3 s** cold, and loading
`llama3.2:3b` again while both were resident took **12.4 s**. During a live
session that is a visible stall. Two sessions using different model tags can
trigger this; two sessions using the same tag share the loaded model.

### 4.4 Planning values

| Model | Weights | KV per 1k ctx | @2048 | @4096 | @8192 | @32768 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `llama3.2:1b` | 0.85 GB | 0.05 GB | 0.95 GB | 1.05 GB | 1.26 GB | 2.49 GB |
| `llama3.2:3b` | 2.15 GB | 0.11 GB | 2.37 GB | **2.61 GB** | 3.05 GB | 5.75 GB |
| `gemma3:4b` | 3.6 GB | 0.15 GB | 3.9 GB | 4.2 GB | 4.8 GB | 8.5 GB |
| `qwen2.5:7b` | 4.9 GB | 0.26 GB | 5.4 GB | **5.96 GB** | 7.0 GB | 13.4 GB |
| `gemma3:12b` | 8.5 GB | 0.44 GB | 9.4 GB | **10.26 GB** | 12.1 GB | 22.9 GB |

These are planning numbers from `ctra.resources`; actual Ollama memory includes
runtime overhead and differs by build. Use `assess_ollama.py` and `/api/ps` on
the target machine.

---

## 5. Disk, queue, network and TTS

### 5.1 Recording rate

Constants in `recordings.py`: 16,000 Hz, mono, 16-bit.

| Quantity | Calculation | Value |
| --- | --- | ---: |
| Per second | 16,000 × 2 | 32,000 B/s |
| Per minute | × 60 | 1.92 MB (1.8 MiB) |
| Per hour | × 3,600 | **115.2 MB (109.9 MiB)** |
| Per 8-hour session | × 8 | **0.92 GB (0.86 GiB)** |
| Per day | × 24 | **2.76 GB (2.57 GiB)** |
| Three 8-hour sessions | × 3 | **2.76 GB (2.57 GiB)** |

There is no compression, rotation or quota. Deleting a session removes its
recording; otherwise the file grows forever.

### 5.2 Queue and backlog

`SessionRuntime.audio_queue = asyncio.Queue(maxsize=32)`, segments capped at
15 s:

| Quantity | Value |
| --- | ---: |
| Max queued audio per session | 32 × 15 s = 480 s |
| Bytes | 480 × 32,000 = **15.36 MB (14.6 MiB)** |
| Three sessions | 43.9 MiB |

If the queue fills, the oldest segment is dropped and a warning is emitted. This
bounds latency but loses audio; it is a useful safety valve, not a substitute
for a global concurrency limit.

### 5.3 Network

| Direction | Rate | Notes |
| --- | ---: | --- |
| Audio up | 32 kB/s = 0.26 Mbit/s per session | Loopback in normal use |
| TTS down | 1.8 MiB WAV per 600 chars | Base64 adds 33 % → 2.4 MiB per event |
| Reasoning | token deltas, a few kB per pass | Streaming |
| Level events | 5 Hz | Small JSON, but fan-out to every client |

At three sessions the audio upstream is only ~0.77 Mbit/s. Network is not the
bottleneck on localhost; message size and fan-out matter for TTS and many
viewer tabs.

### 5.4 TTS message size

At `CTRA_TTS_MAX_CHARS=600` and ~14 chars/s, a reply is ~43 s of audio:

| Form | Size |
| --- | ---: |
| 22.05 kHz, 16-bit mono WAV | 1.8 MiB |
| Base64 in one WebSocket event | **2.4 MiB** |
| 10 connected clients | 24 MiB of fan-out per reply |

The whole WAV is synthesized before `speech.final` is sent. Sentence-level
chunking would reduce time-to-first-audio and peak message size; Opus/streaming
would reduce bandwidth further.

---

## 6. Capacity model

### 6.1 Formulas

Let:

- `C` = core + one shared LLM (`RUNTIME_OVERHEAD + LLM_weights + KV`)
- `A` = per-session ASR workspace (measured marginal)
- `N` = open sessions
- `B` = one browser tab
- `O` = OS and other apps reserve

```text
CTRA RAM   ≈ C + N × A
Machine    ≈ C + N × A + B + O

Recording  = 32,000 B/s × seconds × N
Queue      = 32 × 15 s × 32,000 B/s × N
```

Use measured `A` when available:

- Whisper `base`: ~137 MiB per extra session, ~447 MiB first load.
- Parakeet: ~753 MiB per extra session, ~1,132 MiB first load.
- Mock: ~0.3 MiB per session.

Use `C ≈ 0.4 GiB core (planning) + LLM weights + KV`. The measured core baseline
is only 66 MiB, so 400 MiB is conservative but leaves room for Python, SQLite and
buffers.

### 6.2 Capacity by memory tier

Assumes one shared `llama3.2:3b` @4096 (~2.6 GB), Chrome/dashboard ~0.5 GB, OS
~4 GB, and the measured Whisper/Parakeet marginals:

| Machine | Stack | 1 session | 2 sessions | 3 sessions | Verdict |
| --- | --- | --- | --- | --- | --- |
| 8 GB | mock/mock | ~4.9 GB | ~4.9 GB | ~4.9 GB | Tests/demos |
| 8 GB | base + 3B @4096 | ~8.0 GB | ~8.1 GB | ~8.2 GB | Too tight; use 1B/2k |
| 8 GB | base + 1B @2048 | ~6.5 GB | ~6.6 GB | ~6.8 GB | Workable |
| 16 GB | base + 3B @4096 | ~8.0 GB | ~8.1 GB | ~8.2 GB | Comfortable |
| 16 GB | Parakeet + 3B | ~8.6 GB | ~9.4 GB | ~10.1 GB | 1–2 only |
| 24 GB (this machine) | base + 3B | ~8.0 GB | ~8.1 GB | ~8.2 GB | RAM fine |
| 24 GB | Parakeet + 3B | ~8.6 GB | ~9.4 GB | ~10.1 GB | RAM tight with current apps |
| 24 GB | base + 7B @4096 | ~11.5 GB | ~11.6 GB | ~11.7 GB | Assist/review |
| 32 GB | base + 7B @4096 | ~11.5 GB | ~11.6 GB | ~11.7 GB | Comfortable |

The 24 GB machine looks generous in this table, but the measured **available**
memory was ~6 GB, not 24 GB. The table describes a clean machine; the actual
machine must subtract browser/editor/Ollama already running. This is why the
dashboard should use `ram_available`, not `ram_total`, and why `CTRA_MAX_SESSIONS`
is needed.

### 6.3 Capacity by disk

At 109.9 MiB/hour/session, with 4.2 GiB free and a 1 GiB reserve (+512 MiB
safety):

| Duration | 1 session | 2 sessions | 3 sessions |
| --- | ---: | ---: | ---: |
| 1 h | 110 MiB | 220 MiB | 330 MiB |
| 2 h | 220 MiB | 440 MiB | 660 MiB |
| 4 h | 0.43 GiB | 0.86 GiB | 1.29 GiB |
| **8 h** | **0.86 GiB** | **1.72 GiB** | **2.57 GiB** |
| 24 h | 2.57 GiB | 5.15 GiB | 7.72 GiB |

Usable disk today: `4.2 GiB − 1 GiB reserve − 0.5 GiB safety ≈ 2.7 GiB`.

| Scenario | Time until full |
| --- | ---: |
| One session recording | **~25 h** |
| Two sessions recording | **~12.5 h** |
| Three sessions recording | **~8.3 h** |

That last row is the important one: three concurrent 8-hour recordings fill the
current free space almost exactly. A retention/quota feature is not optional if
multi-session is a supported mode.

### 6.4 Other budgets

| Resource | Per session | Notes |
| --- | ---: | --- |
| ASR queue | 14.6 MiB max | Drops oldest when full |
| Recording | 110 MiB/h | Uncompressed |
| TTS event | 2.4 MiB per 600 chars | Base64, per client |
| Audio upstream | 0.26 Mbit/s | Loopback normally |
| SQLite writes | ~1 utterance per few seconds | Small, but synchronous |
| Model disk | 145 MB–3.1 GB per ASR model; 0.7–8.1 GB per LLM | Caches accumulate |

---

## 7. Review of the built-in resource estimator

`ctra.resources.estimate_stack()` is a useful planning tool, but it models **one
stack**, not a running multi-session process. Its constants:

| Constant | Value | Comment |
| --- | ---: | --- |
| `RUNTIME_OVERHEAD_BYTES` | 400 MB | Conservative; measured mock core is 66 MB |
| `DISK_SAFETY_BYTES` | 512 MB | Good, but does not include recording growth |
| Whisper `base` | 145 MB disk / 600 MB RAM / 2 cores | RAM is peak, not marginal |
| Parakeet | 640 MB disk / 2.2 GB RAM / 4 cores | Very conservative vs measured ~0.75–1.1 GB per session |
| LLM | weights + `kv_per_1k × ctx` | Correct for one loaded model |
| TTS | 80 MB | Reasonable |

What it does right:

- Bounds `num_ctx` and warns above 32k.
- Uses total and available RAM separately, and live disk.
- Distinguishes installed vs download size.
- Warns on CPU cores and missing GPU.
- Gives a clear comfortable/tight/insufficient verdict.

What it misses:

1. **No session count.** `estimate_stack()` has no `sessions` parameter, so it
   cannot express “this fits once but not three times”.
2. **No shared/per-session split.** LLM weights are added once (correct for one
   Ollama model), but ASR is added once too; the actual process adds workspace
   per session. Conversely, a user might multiply the whole stack by N, which
   would wrongly duplicate the LLM.
3. **Parakeet is overestimated per session** (2.2 GB vs measured ~0.75–1.1 GB),
   which is safe but makes the German option look impossible.
4. **No browser/OS reserve.** The docstring excludes the browser, but the verdict
   does not show the machine-level total, so “comfortable” can be misleading on
   a busy laptop.
5. **No recording disk.** Disk only covers model downloads + 512 MB; a long
   session can fill the volume without changing the verdict.
6. **macOS GPU memory is total RAM.** `_gpu()` returns `(total_ram, "metal",
   unified=True)`, so `gpu_offload` cannot fire for a unified-memory Mac; the
   estimator cannot warn that the GPU budget is shared with everything else.
7. **No idle/model lifecycle.** It assumes models are loaded once and stay; it
   cannot warn that four sessions will load four Whisper instances.
8. **No network/TTS message size.** Not critical, but relevant for many clients.

Proposed estimator shape:

```text
shared = core + one_LLM(weights + kv(ctx)) + tts
per_session = ASR_workspace(engine, model) + queue + browser_share
total = shared + sessions × per_session
machine = total + os_reserve + browser
disk_needed = model_download + recording_rate × hours × sessions + safety
```

Acceptance criteria:

- 1/2/4-session estimates within ~25 % of `assess_runtime_memory.py`.
- Parakeet uses the measured marginal, not a flat 2.2 GB.
- Disk verdict includes recording hours at the selected session count.
- UI shows both “CTRA needs” and “machine total, including OS/browser”.

---

## 8. Resource-focused alternatives

Full feature/quality analysis is in the companion reports; this table focuses on
footprint and fit.

### LLM

| Option | Memory @4k | Speed | Disk | Fit |
| --- | ---: | ---: | ---: | ---: |
| Ollama `llama3.2:3b` (today) | 2.4–2.6 GB | 30–38 tok/s | 1.9 GB | **5** |
| Ollama `llama3.2:1b` | ~1.0 GB | faster | 0.7 GB | 4 (8 GB) |
| Ollama `qwen2.5:7b` | ~6 GB | slower | 4.7 GB | 4 (assist) |
| Ollama `gemma3:12b` | ~10.3 GB | slow | 8.1 GB | 3 (24 GB assist) |
| Ollama `gemma4:e4b` QAT | unclear; 6.1 GB disk | ~26 tok/s | 6.1 GB | 3 |
| llama.cpp server | similar | similar | similar | 4 |
| MLX-LM | similar/faster | potentially faster on M3 | similar | 3 (Mac) |
| Cloud | 0 local | network | 0 | 2 (opt-in) |

### STT

| Option | Disk | RSS per session | Latency | Fit |
| --- | ---: | ---: | ---: | ---: |
| faster-whisper `base` | 145 MB | 137 MB marginal / 447 MB first | 0.6–1.1 s | **5 (single session)** |
| faster-whisper `small` | 484 MB | ~650 MB plan | ~3 s | 3 |
| faster-whisper `large-v3-turbo` | 1.5 GB | 3–5 GB plan | ~16 s CPU | 3 (assist) |
| Parakeet / sherpa | 640 MB | 753 MB marginal / 1.13 GB first | 0.9–1.6 s | **5 German / 2 multi-session** |
| whisper.cpp + Metal | 145 MB+ | lower | fast | 4 (runtime) |
| MLX Whisper | 145 MB+ | unified | fast | 3 (Mac) |
| Cloud | 0 | 0 | network | 1 (opt-in) |

### TTS

| Option | Server RAM | Quality | Fit |
| --- | ---: | --- | ---: |
| `say` / `espeak` (today) | ~0 persistent | OS-dependent | **5 / 3** |
| Piper | ~50–100 MB | good neural | **5 (next)** |
| Kokoro | ~100–300 MB | good | 3 |
| Supertonic 3 | ~100–300 MB | good, multilingual | 4 |
| Qwen3-TTS | 1–2 GB+ | very good | 2 (GPU) |
| Browser Web Speech | 0 server | variable | 3 |
| Cloud | 0 | excellent | 1 (opt-in) |

### VAD / storage / transport

| Alternative | Added cost | Benefit | Fit |
| --- | ---: | --- | ---: |
| Silero VAD | ~1–2 MB model + CPU | Better noise/hallucination behaviour | Add optional |
| FLAC recording | CPU encode, lower disk | 2–3× smaller lossless | Add optional |
| Opus recording | CPU encode, lower disk | 8–16× smaller lossy | Later |
| WebRTC/Opus transport | Complexity, signalling | Remote/mobile, echo cancellation | Later |
| Postgres | Ops overhead | Multi-user/analytics | Not now |

---

## 9. Reproduction

All commands run from the repository root. The scripts start isolated cores on
their own ports and clean up; they do not touch `data/` unless `--data-dir` is
passed.

```bash
# 1. Multi-session ASR memory (starts a core, generates a probe WAV with say)
make assess-runtime

# Explicit Whisper run
uv run --project services/core python services/core/scripts/assess_runtime_memory.py \
  --engine faster-whisper --model base --sessions 4

# Parakeet run (needs `make models-sherpa`)
uv run --project services/core python services/core/scripts/assess_runtime_memory.py \
  --engine sherpa-onnx --model parakeet-tdt-0.6b-v3 --sessions 2

# 2. Ollama load/memory/speed
make assess-ollama
uv run --project services/core python services/core/scripts/assess_ollama.py \
  --models llama3.2:3b gemma4:e4b-it-qat --num-ctx 4096 --num-predict 64

# 3. Disk/queue/TTS arithmetic
make assess-capacity
uv run --project services/core python services/core/scripts/assess_capacity.py \
  --sessions 3 --hours 8 --asr-model base --llm-model llama3.2:3b --num-ctx 4096
```

Expected output shape (this run, 13 Dec 2026):

```text
# assess_runtime_memory --engine faster-whisper --model base --sessions 4
baseline 65.7 MB -> retained 923.6 MB
session 1: 512.3 MB (+446.6 MB), ASR 1060 ms
session 2: 648.7 MB (+136.4 MB), ASR  844 ms
session 3: 786.9 MB (+138.2 MB), ASR  852 ms
session 4: 923.6 MB (+136.7 MB), ASR  863 ms

# assess_runtime_memory --engine sherpa-onnx --model parakeet-tdt-0.6b-v3 --sessions 2
baseline 65.7 MB -> retained 1950.6 MB
session 1: 1197.9 MB (+1132.2 MB), ASR 1597 ms
session 2: 1950.6 MB (+ 752.7 MB), ASR  932 ms

# assess_ollama --models llama3.2:3b gemma4:e4b-it-qat --num-ctx 4096
model                   diskGB   load  prompt   tok/s   wall    VRAM
llama3.2:3b               1.88  0.001   0.041    38.6   0.46    2.39
gemma4:e4b-it-qat         5.72  0.001   0.069    26.2   1.30    0.30
```

See [`services/core/scripts/README.md`](services/core/scripts/README.md) for all
flags and caveats.

---

## 10. Summary

1. **Whisper `base` costs ~137 MiB per extra session** and ~447 MiB for the first
   load; 4 sessions retain **924 MiB** after all sockets close.
2. **Parakeet costs ~753 MiB per extra session** and ~1.13 GiB for the first;
   2 sessions retain **1.95 GiB**, 3 sessions **~2.7 GiB**.
3. **The core does not release models when sessions go idle.** A model pool with
   refcount/TTL is the smallest high-impact architecture change.
4. **`llama3.2:3b` at 4096 is ~2.6 GB and 30–38 tok/s**; the 17 GB default
   context is already avoided. Model swaps cost 10–12 s and must be governed.
5. **Raw PCM is 110 MiB/hour/session.** With 4.2 GiB free, the machine has
   ~25 h of single-session recording or ~8 h of three-session recording.
6. **The estimator should move from “one stack” to “shared + N per-session”**
   and include recording growth, available RAM and the browser/OS reserve.
7. **The next quality steps are cheap in RAM** (Piper ~50–100 MB, Silero VAD
   ~1–2 MB), while the next quality step in STT (Parakeet) is expensive in
   per-session RAM until the pool exists.
