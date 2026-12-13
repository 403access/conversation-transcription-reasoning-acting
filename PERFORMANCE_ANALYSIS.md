# CTRA — Performance Analysis (summary)

**Date:** 13 December 2026  
**Canonical page:** [`docs/docs/performance.md`](docs/docs/performance.md) — also
published in the Docusaurus site under **Concepts → Performance**.
**Follow-up:** [`NATIVE_PERFORMANCE_PLAN.md`](NATIVE_PERFORMANCE_PLAN.md) —
what changed after the first performance pass, current regressions, and the
native-ASR decision.

> **Implementation status (13 Dec):** PR #9 (`54d39ef` on `origin/main`) ships
> MPS ASR, 450/8 s segmentation, Ollama governance, chunked TTS, dashboard
> render isolation, the shared ASR pool, recording guard, queued fan-out,
> incremental peaks, session-aware estimates/diagnostics and a Parakeet profile.
> Remaining: integrate the clickable-word/accuracy branch, conditional word
> timestamps, streaming ASR/partials, pipeline overlap, Opus/FLAC and MLX-LM.
> See [`NATIVE_PERFORMANCE_PLAN.md`](NATIVE_PERFORMANCE_PLAN.md) §1.2 for the
> branch divergence and conflict list.

This is the short index for the performance work. The full assessment — latency
budget, measured costs, ranked improvements, before/after tables and open
questions — lives in the docs page so the repository and the deployed site stay
in sync. Model accuracy is covered in [`STT_ANALYSIS.md`](STT_ANALYSIS.md) and
[`TTS_ANALYSIS.md`](TTS_ANALYSIS.md); resource arithmetic is in
[`RESOURCE_USAGE_AND_CAPACITY.md`](RESOURCE_USAGE_AND_CAPACITY.md) and
[`TECH_STACK_ARCHITECTURE_REPORT.md`](TECH_STACK_ARCHITECTURE_REPORT.md).

## Bottom line

The stack is appropriate. The inexpensive wins are the ASR backend (MPS on
Apple Silicon), the VAD/reasoning cadence, sentence-chunked TTS and the
dashboard render loop. The expensive wins are a shared ASR model pool and
recording retention/compression. SQLite, base64 and the event loop are **not**
the bottleneck at one to three sessions.

| Dimension | Achievable improvement | Main lever |
| --- | --- | --- |
| Speech end → transcript visible | −30 to −50% | MPS ASR, shorter VAD hangover, shorter forced segments, fewer word timestamps |
| Speech end → first spoken word | −40 to −55% | Above + shorter debounce + chunked TTS + Ollama `keep_alive` |
| Concurrent-session capacity | 4 Whisper sessions 924 MB → **288 MB measured**; 2 Parakeet 1.95 GB → **1.25 GB**; ~10× disk with Opus | Shared model pool; recording quota + Opus |
| Dashboard main-thread work | 5–20× less | Memoise panels, batch deltas, throttle level, virtualise transcript |
| Accuracy at the same speed | +9 WER points | Parakeet as default once models are pooled |

## Selected measurements

| Path | Result |
| --- | --- |
| faster-whisper `base`, CPU int8, 15 s clip | 2.96 s (~5× realtime, loaded machine) |
| faster-whisper `base`, MPS float16, same clip | **1.44 s — 2.06× faster best case**; 1.35–1.6× in a repeat, 99.4% identical text |
| faster-whisper `base`, ten-fixture eval, MPS vs CPU | 26.1–26.2% WER, p95 1.07–1.12 s vs 0.98–1.10 s — **parity** |
| Parakeet TDT v3, 8 s clip | 0.89 s warm (~9× realtime, loaded machine) |
| Apple SpeechAnalyzer, 10-fixture eval | **16.3% WER, p95 367 ms, RTF 36.2×**, 67.8 MB core RSS |
| 10-fixture eval, loaded machine | base 26.6% WER / 7.2× RTF; Parakeet **17.6% WER / 15.6× RTF** |
| SQLite, 100 inserts with commit | 6.9 ms (0.07 ms/commit) |
| EnergySegmenter, 30 s audio | 5.9 ms (0.02% of a core) |
| `say`, 405 chars | 2.58 s → 38.2 s audio (14.8× realtime) |

Measurements were taken on a busy M3 MacBook Air (load 13–38), so absolute
latencies are a pessimistic bound. See the docs page for the method, caveats and
reproduction commands and the implementation status of each item.

## Status and next

PR #9 shipped items 1–9 below in some form (MPS, chunked TTS, render
isolation, shorter segmentation, Ollama governance, shared pool, recording
quota, queued fan-out/incremental peaks and the session-aware estimator). The
remaining work is:

1. **Integrate** the clickable-word/accuracy branch with PR #9 (see
   [`NATIVE_PERFORMANCE_PLAN.md`](NATIVE_PERFORMANCE_PLAN.md) §1.2).
2. **Conditional word timestamps**: precise on MPS, estimated on CPU.
3. **Streaming ASR + partial transcripts**, then overlap reasoning/TTS with the
   LLM stream.
4. **Opus/FLAC** recording archive.
5. **MLX-LM** evaluation, if ASR/streaming is already solved.

The original ranked list, retained for context:

1. MPS ASR with CPU fallback and WER parity validation (shipped in PR #9).
2. Sentence-chunked TTS (shipped).
3. Isolate the dashboard render loop (shipped; merge with word buttons).
4. Tune segmentation (`silence_ms`, `max_utterance_ms`, `word_timestamps`)
   (segmentation shipped; conditional word timestamps remain).
5. Govern Ollama (`keep_alive`, `num_predict`, one loaded model) (shipped).
6. Shared ASR pool + idle eviction + session cap (shipped).
7. Recording quota, then Opus/FLAC compression (quota shipped; compression
   remains).
8. Efficient broadcast and incremental waveform peaks (shipped).
9. Estimator with sessions, disk growth and browser/OS reserve (shipped).
10. Streaming ASR for sub-second partial transcripts (only with a product
    reason) (remaining).
