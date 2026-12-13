# CTRA native ASR helper (Apple Speech)

A small Swift CLI around `SpeechAnalyzer` / `SpeechTranscriber`, the macOS 27+
on-device speech stack. It is the first native step in
[`NATIVE_PERFORMANCE_PLAN.md`](../../NATIVE_PERFORMANCE_PLAN.md): the model runs
on Apple's speech runtime (outside the Python process), not on CPU Whisper.

**Status: wired as an opt-in CTRA engine.** The Python adapter
(`ctra.asr.apple_speech`) keeps one stdio helper alive; `make native-build` and
`CTRA_ASR_ENGINE=apple-speech` (or `CTRA_ASR_PREFER=apple-speech`) select it.
Streaming `transcript.partial` events are still the next step.

## Build

Requires macOS 27+ and Xcode/Swift 6.4+ (the `AnalyzerInputConverter` API used
here is macOS 27).

```bash
cd native/ctra-asr
swift build -c release
```

## Run

```bash
.build/release/ctra-asr --file /tmp/probe.wav --locale en-US
.build/release/ctra-asr --file /tmp/probe-de.wav --locale de-DE
```

Output is one JSON object per line:

```json
{"type":"partial","text":"Hello from the Native Speech Analy","language":"en_US"}
{"type":"final","text":"Hello from the Native Speech Analyzer.","language":"en_US"}
```

`partial` events are volatile and should replace the previous partial in the UI;
`final` events are stable. The speech asset is downloaded once by the system via
`AssetInventory`, then reused offline. The model runs outside the app process,
so it does not add its weights to CTRA's RSS.

## Measured on this machine

| Input | Result |
| --- | --- |
| 2.2 s macOS `say` English TTS | **0.29 s** wall, exact text, 10 partials + final |
| 2.2 s macOS `say` German TTS | **~0.3 s** wall, exact text, German `de_DE` asset |
| 15 s film slice via `--stdio` | **0.32–0.39 s** warm, good transcript |
| Ten-fixture CTRA eval | **16.3% WER, p95 367 ms, RTF 36.2×** |
| Two concurrent sessions (core RSS) | **67.8 MB retained**; ASR 316 ms first, 144 ms warm |

The ten-fixture result is better than Parakeet TDT v3 (17.6% WER, p95 0.9 s)
and Whisper `base` (26.6% WER, p95 2.0 s) on the same fixtures, at much lower
process memory. The 44 s whole-file mode is weaker than the per-segment stdio
path; CTRA uses the per-segment path.

## Remaining work

1. ~~Add a `--stdio` mode~~ — done; newline-delimited JSON with base64 PCM.
2. ~~Add `AppleSpeechTranscriber` with a persistent child process~~ — done.
3. ~~Wire `CTRA_ASR_ENGINE=apple-speech` / detection~~ — done.
4. ~~Compare WER, p95 and RSS against Whisper/Parakeet~~ — done (16.3% WER,
   p95 367 ms, 67.8 MB core RSS).
5. **Emit `transcript.partial` over the WebSocket.** The helper already emits
   volatile partials; the current adapter discards them and returns the final
   text. This is the remaining latency step.
6. Decide the default policy. Apple Speech needs a locale (no auto-detect), so
   it fits a language-pinned profile; `auto` still prefers faster-whisper.

## License / platform

Uses Apple's Speech framework and system-managed speech assets. macOS 27+ only;
the Linux/Docker path continues to use faster-whisper or sherpa-onnx.
