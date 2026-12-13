# CTRA — Performance Analysis (summary)

**Date:** 13 December 2026  
**Canonical page:** [`docs/docs/performance.md`](docs/docs/performance.md) — also
published in the Docusaurus site under **Concepts → Performance**.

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
| Concurrent-session capacity | ~2× RAM, ~10× disk | Shared model pool; recording quota + Opus |
| Dashboard main-thread work | 5–20× less | Memoise panels, batch deltas, throttle level, virtualise transcript |
| Accuracy at the same speed | +9 WER points | Parakeet as default once models are pooled |

## Selected measurements

| Path | Result |
| --- | --- |
| faster-whisper `base`, CPU int8, 15 s clip | 2.96 s (~5× realtime, loaded machine) |
| faster-whisper `base`, MPS float16, same clip | **1.44 s — 2.06× faster**, 99.4% identical text |
| Parakeet TDT v3, 8 s clip | 0.89 s warm (~9× realtime, loaded machine) |
| 10-fixture eval, loaded machine | base 27.2% WER / 7.3× RTF; Parakeet **18.2% WER / 15.2× RTF** |
| SQLite, 100 inserts with commit | 6.9 ms (0.07 ms/commit) |
| EnergySegmenter, 30 s audio | 5.9 ms (0.02% of a core) |
| `say`, 405 chars | 2.58 s → 38.2 s audio (14.8× realtime) |

Measurements were taken on a busy M3 MacBook Air (load 13–38), so absolute
latencies are a pessimistic bound. See the docs page for the method, caveats and
reproduction commands and the implementation status of each item.

## Priority

1. MPS ASR with CPU fallback and WER parity validation.
2. Sentence-chunked TTS.
3. Isolate the dashboard render loop.
4. Tune segmentation (`silence_ms`, `max_utterance_ms`, `word_timestamps`).
5. Govern Ollama (`keep_alive`, `num_predict`, one loaded model).
6. Shared ASR pool + idle eviction + session cap.
7. Recording quota, then Opus/FLAC compression.
8. Efficient broadcast and incremental waveform peaks.
9. Estimator with sessions, disk growth and browser/OS reserve.
10. Streaming ASR for sub-second partial transcripts (only with a product reason).
