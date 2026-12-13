---
sidebar_position: 7
title: Performance
description: Where CTRA spends its milliseconds, what the stack costs, and the ranked plan to make the loop faster.
---

# Performance and latency

This page answers three questions with measurements rather than intuition:

1. **Where does the time go** between someone speaking and the transcript, reasoning and voice appearing?
2. **What does the stack cost** in CPU, memory and disk per session?
3. **Which changes are worth making**, in what order, and how much can they buy?

The short version: the architecture is a good fit. The inexpensive wins are the
ASR backend, the VAD/reasoning cadence, sentence-chunked TTS, and the dashboard
render loop. The expensive wins are model lifecycle (a shared ASR pool) and
recording retention. Replacing FastAPI, asyncio or SQLite would not help: those
cost single-digit milliseconds per event.

## Implementation status

| Item | Status |
| --- | --- |
| MPS ASR backend on Apple Silicon, CPU fallback | Shipped |
| Shorter VAD hangover and forced segments | Shipped |
| Ollama `keep_alive`, bounded `num_predict`, `/api/ps` | Shipped |
| Sentence-chunked TTS with client playback queue | Shipped |
| Sentence streaming while the LLM is still generating | Shipped |
| Memoised dashboard trees, batched deltas, incremental peaks | Shipped |
| Shared ASR pool, idle eviction, session cap | Shipped |
| Per-session recording budget and age/total retention | Shipped |
| Session/recording-aware estimator and `/api/diagnostics` | Shipped |
| Parakeet profile and `CTRA_ASR_PREFER` | Shipped |
| Native Apple Speech engine, partials and profile | Shipped (macOS 27+, opt-in) |
| Opus/FLAC recording archive | Deferred: needs a recording-reader abstraction |
| Streaming ASR on non-Apple engines, MLX evaluation | Deferred: research spike |

The deferred items are not blocked by the stack. Recording compression needs the
WAV range, clips, peaks and benchmark readers to understand a second container;
non-Apple streaming needs a model that emits partial hypotheses natively.

The remaining near-term work is the clickable-word integration, conditional word
timestamps, streaming ASR/partials and pipeline overlap. See
[`NATIVE_PERFORMANCE_PLAN.md`](https://github.com/403access/conversation-transcription-reasoning-acting/blob/main/NATIVE_PERFORMANCE_PLAN.md)
for the integration checklist and native decision.

## Method and caveats

Measurements were taken on 13 December 2026 on an Apple M3 MacBook Air
(8 CPU cores, 10-core GPU, 24 GB unified memory, macOS 27.2.1) with Python
3.12.16, faster-whisper 1.2.1 / CTranslate2 4.9.2, sherpa-onnx 2.0.4 and
Ollama 0.40.22. The machine was a busy developer laptop: load average ranged
from 13 to 38 during the runs, mostly because another ASR evaluation was
running. **Absolute latencies are therefore a pessimistic lower bound.** The
relative comparisons (CPU vs MPS, base vs Parakeet) and the idle-ish numbers in
the [committed accuracy report](https://github.com/403access/conversation-transcription-reasoning-acting/tree/main/reports/asr-accuracy/2026-12-13)
are the numbers to trust for planning.

Two further caveats:

- Memory is reported as RSS from `ps`; macOS shares mapped pages between
  processes, so the marginal cost of a model is not its file size.
- The dashboard render costs are derived from the code path (event frequency ×
  rendered nodes), not from a Chrome performance profile. They are directional.

## Latency budget

Pre-PR #9 baseline, warm engines. The post-PR #9 budget is in
[Before and after](#before-and-after) below; the numbers here remain useful as
the “before” measurement.

| Stage | Typical cost | Notes |
| --- | ---: | --- |
| Speech ends → segment closes | **650 ms** | `silence_ms` before PR #9 (now 450 ms) |
| ASR, 5–15 s utterance | **0.6–2.9 s** | CPU baseline; MPS reduces this by 1.4–1.6× typical |
| **Transcript visible** | **~1.3–2.4 s** | VAD hangover + one ASR pass |
| Reasoning debounce | **1.2 s** | `reason_debounce_ms` in `balanced` |
| LLM, 80-word reply | **1.3–3.7 s** | 50–110 tokens at 30–38 tok/s; now capped at 160 tokens |
| TTS, whole reply | **1.5–2.6 s** | 405 chars → 38 s audio / 1.69 MB WAV; now sentence-chunked |
| **Speech end → first spoken word** | **~5–10 s** | VAD + ASR + debounce + LLM + full TTS |

The two structural facts behind those numbers:

- **Transcript latency is bounded by the VAD hangover plus one ASR pass.** No
  amount of database tuning changes it; the model backend and the segment
  boundaries do. PR #9 cut the hangover to 450 ms and the forced cut to 8 s.
- **Voice latency was bounded by synthesising the whole reply before anything
  was sent.** PR #9 now sends sentence chunks and queues playback client-side;
  the remaining limit is the first chunk plus the LLM's first sentence.

## Measured costs

| Path | Measurement | Reading |
| --- | --- | --- |
| faster-whisper `base`, CPU int8, 15 s clip | 2.96 s best | ~5× realtime under load |
| faster-whisper `base`, **MPS float16**, same clip | **1.44 s best** | **2.06× faster** best case; 1.35–1.6× in a repeat, 99.4% identical text |
| faster-whisper `base`, ten-fixture eval, MPS vs CPU | base: 26.1–26.2% WER, p95 1.07–1.12 s vs 0.98–1.10 s | **Parity**, not 2×; keep MPS as an opt-in/contention trade-off |
| faster-whisper `small`, ten-fixture eval, MPS vs CPU | 21.5% WER both; p95 1.88 s vs 1.46 s in one pair | CPU can win on shorter segments |
| `base` with `word_timestamps=True` | +8–17% wall time | Paid on every utterance for clickable words |
| Parakeet TDT v3, 8 s clip | 0.89 s warm | ~9× realtime under load |
| **Apple SpeechAnalyzer**, ten-fixture eval | **16.3% WER, p95 367 ms, RTF 36.2×** | Native macOS 27+ helper; 67.8 MB core RSS |
| Eval, 10 fixtures (loaded machine) | base: 7.2× RTF, 26.6% WER, p95 2.0 s | Parakeet: **15.6× RTF, 17.6% WER, p95 0.9 s** |
| Ollama `llama3.2:3b` @4096 | 13.3 tok/s at load 13.6; 30–38 tok/s idle | Generation, not TTFT, is the cost |
| `say`, 405 chars | 2.58 s synthesis → 38.2 s audio | 14.8× realtime |
| SQLite, 100 inserts with commit | 6.9 ms | **0.07 ms/commit — not a bottleneck** |
| EnergySegmenter, 30 s audio | 5.9 ms | **0.02% of a core** |
| `waveform_peaks`, 50 MB file | 6.9 ms one-shot | **Fixed in PR #9**: incremental tail read |
| base64 + JSON for a 2.4 MB speech event | 2.1 + 5.0 ms | ~7 ms per reply; not the main cost |

The 10-fixture evaluation (seven public-domain film scenes and three AMI meeting
windows) is the fairest accuracy/speed comparison available today. Apple's
native SpeechAnalyzer is the fastest and most accurate on this set, but it needs
macOS 27+ and a fixed locale; Parakeet is the cross-platform runner-up, and its
cost is memory rather than time.

## What is *not* the bottleneck

- **SQLite.** Each commit costs about 0.07 ms. A writer thread, batching or
  `asyncio.to_thread` around the store would be defensive engineering, not a
  measurable win at one to three sessions.
- **Base64 and JSON.** A large speech event costs ~7 ms on the event loop. It is
  worth encoding once for fan-out and chunking the payload, but it is not where
  the seconds are.
- **NumPy VAD.** The segmenter processes 30 s of audio in 5.9 ms (0.02% of a
  core). The energy VAD's problem is semantic (hangover, music, long forced
  cuts), not computational.
- **FastAPI/Uvicorn.** The HTTP and socket layer is negligible next to model
  inference. A different framework would not move the numbers on this page.

## Improvement plan

### P0 — days, highest return per effort

| Change | Expected gain | Status |
| --- | --- | --- |
| **MPS ASR backend on Apple Silicon** (`device="mps"`, `compute_type="float16"` with CPU fallback) | **−50% ASR wall time** on long clean clips; 2.06× best case, 1.35–1.6× repeat, **ten-fixture p95 parity** | **Shipped in PR #9**; keep as opt-in/contention trade-off, not a 2× headline |
| **Sentence-chunked TTS** (synthesise and send per sentence, queue playback client-side) | First audio **3–4× sooner**; peak message ~10× smaller | **Shipped in PR #9**; verify Stop/export/replay |
| **Isolate the dashboard render loop** (memoise transcript/canvas/range, batch delta events, throttle the level meter, virtualise after ~500 lines) | **5–20× less main-thread work** on long sessions | **Shipped in PR #9**; must be preserved when clickable words are merged |
| **Tune segmentation** (`silence_ms 650→450`, `max_utterance_ms 15 s→8 s`, stop forcing `word_timestamps` on every utterance) | **−0.3–0.5 s** transcript latency; lower ASR p95 | Segmentation **shipped**; conditional word timestamps **remaining** |
| **Govern Ollama** (`keep_alive` ~30 m, `num_predict` ~160 live, one loaded model) | Removes **10–12 s model swaps**; bounds generation | **Shipped in PR #9**; measure model-swap behaviour with multiple models |

### P1 — 1–2 weeks, capacity and robustness

| Change | Expected gain | Status |
| --- | --- | --- |
| **Shared ASR pool** with refcount, idle TTL, LRU eviction, session cap and a global ASR semaphore | 4 Whisper sessions **924 MB → ~500 MB**; 3 Parakeet sessions **~2.7 GB → ~1.2 GB**; idle returns to ~66 MB | **Shipped in PR #9**; measure pool queueing (`CTRA_ASR_CONCURRENCY=1`) |
| **Recording guard** (`CTRA_RECORDING_MAX_GB`/age, warn at 80%, stop cleanly) then Opus or FLAC | **110 MB/h → ~11 MB/h** with Opus; 3 × 8 h from 2.57 GB to ~0.26 GB | Quota/retention **shipped**; Opus/FLAC **deferred** |
| **Efficient broadcast** (serialise once, per-connection bounded send queue) | Protects p95 with multiple viewers and large speech events | **Shipped in PR #9** |
| **Incremental waveform peaks** (cache by time bucket or maintain a rolling buffer in the recorder) | Removes an O(file) scan every second | **Shipped in PR #9** |
| **Honest estimator** (session count, shared/per-session split, browser/OS reserve, recording hours) | Capacity verdicts that match the running process | **Shipped in PR #9** |
| **Latency budget instrumentation** (`vad_close`, `asr`, `llm_ttft`, `llm_total`, `tts_first_audio`) | Makes every later change verifiable | Partial: add `asr_wait_ms`, pool queue depth, `tts_first_chunk_ms` |

### P2 — only with a product reason

- **Streaming or partial ASR** (Moonshine, sherpa streaming, or sliding-window
  Whisper). The only credible route to **0.3–0.6 s** transcript latency, because
  it removes the hangover and waits for the utterance to finish. Expect 1–2
  weeks and more decode work.
- **Parakeet as the default STT** on 16 GB+ machines. The pool now makes its
  memory acceptable and the new `parakeet` profile is selectable, but the default
  `auto` still prefers faster-whisper. It wins on both WER and throughput;
  German WER is the deciding number and is still unmeasured.
- **MLX-LM or whisper.cpp** evaluation for another 1.3–2× on Apple Silicon.
  Another runtime to integrate; do it after the cheap wins.

## Before and after

Modelled from the measured stage costs above; ranges are deliberately wide.

| Stage | Before PR #9 | After PR #9 |
| --- | ---: | ---: |
| Segment close | 650 ms | 450 ms |
| ASR (5 s utterance) | 1.0 s | 0.5 s |
| **Transcript visible** | **~1.65 s** | **~0.95 s** |
| Debounce (profile-dependent) | 1.2 s | 1.2 s |
| LLM (80 words) | 2.4 s | 1.8 s |
| First TTS audio | 2.0 s | **0.3–0.9 s** (first sentence, overlapped with the LLM) |
| **Speech end → first spoken word** | **~8.3 s** | **~3.8–5.5 s** |

## Capacity

| Resource | Before PR #9 | After PR #9 |
| --- | ---: | ---: |
| 4 Whisper sessions RSS | 924 MB | **288 MB measured** (shared pool) |
| 3 Parakeet sessions RSS | ~2.7 GB | **~1.25 GB measured for 2** (shared pool) |
| Idle RSS | retained | ~66 MB after TTL |
| 3 × 8 h recording | 2.57 GB | **2.57 GB** (quota only; Opus/FLAC deferred) |
| TTS payload per reply/client | 2.4–3.3 MB | ~0.2–0.3 MB per chunk |
| Dashboard renders/s | 15–50 full page | 2–5 isolated |

Raw PCM is 32,000 bytes per second: 110 MiB per hour per session, 0.86 GiB per
8-hour session. At the time of measurement this machine had **3.8 GiB free**,
so three concurrent 8-hour sessions would fill the volume. A recording quota is
the most urgent capacity fix; compression is the multiplier.

## What not to do

- Do not replace FastAPI, asyncio or SQLite. The measured Python overhead is not
  where the latency is.
- Do not move SQLite to a writer thread as a first move; it is 0.07 ms per
  commit.
- Do not split into microservices now that the shared model pool exists; the
  remaining bottleneck is streaming/endpointing, not process architecture.
- Do not add PyTorch or multi-gigabyte models to the base install.
- Do not run multiple different Ollama models concurrently on 8–16 GB machines.
- Do not assume raw CTranslate2 `device="auto"` picks MPS. CTRA's
  `CTRA_ASR_DEVICE=auto` now resolves MPS explicitly on arm64 macOS; the library
  default still chooses CUDA or CPU.

## Reproducing

```bash
# Accuracy and per-utterance latency over ten fixtures
make eval-asr

# Multi-session ASR memory (starts an isolated core)
make assess-runtime

# Ollama load time, memory and tokens/s at CTRA's context
make assess-ollama

# Audio, queue, TTS and disk arithmetic
make assess-capacity
```

The MPS comparison can be reproduced with a short script against a fixture:

```python
import wave
import numpy as np
from faster_whisper import WhisperModel

with wave.open("services/core/fixtures/asr/clean-interrogation.wav") as handle:
    pcm = np.frombuffer(handle.readframes(handle.getnframes()), dtype=np.int16)

audio = pcm[16_000 * 6 : 16_000 * 21].astype(np.float32) / 32768.0

for device, compute_type in (("cpu", "int8"), ("mps", "float16")):
    model = WhisperModel("base", device=device, compute_type=compute_type)
    segments, _ = model.transcribe(
        audio, beam_size=1, language=None, vad_filter=False,
        condition_on_previous_text=False, word_timestamps=False,
    )
    print(device, " ".join(segment.text.strip() for segment in segments)[:120])
```

## Open questions

1. **MPS accuracy parity** across the full fixture set, not one clip. The single
   15 s comparison was 99.4% similar; the merged code needs a full WER run
   before `CTRA_ASR_DEVICE=auto` is trusted for every model size.
2. **GPU contention.** ASR on MPS shares the 10-core GPU with Ollama. The ASR
   win is 2× in isolation; the combined live-loop win needs a paired benchmark.
3. **Parakeet German WER** on the fixtures. The memory cost is known, the German
   accuracy claim is not yet measured.
4. **Browser profile on a long session.** The render-path analysis is code-level;
   a 1-hour transcript profile would quantify it.
