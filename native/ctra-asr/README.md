# CTRA native ASR helper (Apple Speech)

A small Swift CLI around `SpeechAnalyzer` / `SpeechTranscriber`, the macOS 27+
on-device speech stack. It is the first native step in
[`NATIVE_PERFORMANCE_PLAN.md`](../../NATIVE_PERFORMANCE_PLAN.md): the model runs
on Apple's speech runtime (outside the Python process), not on CPU Whisper.

**Status: working prototype, not wired into CTRA yet.** It proves the native
path, streaming volatility and German support; the next step is a persistent
stdio helper and a `Transcriber` adapter behind the existing runtime.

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
| 15 s film slice | **0.38 s** wall; clean speech, but film mix loses some dialogue |
| 44.7 s film fixture | **0.93 s** wall; only a short final — Apple's model is tuned for live/meeting speech, not dense film mixes |

The film result is a warning, not a verdict: compare on the CTRA microphone
fixtures before making this the default. For clean close-talk audio it is fast
and accurate; for dense film audio Whisper/Parakeet still win.

## Next integration step

1. Add a `--stdio` mode: length-prefixed 16 kHz int16 PCM in, JSON events out.
2. Add `ctra.asr.apple_speech.AppleSpeechTranscriber` with a persistent child
   process, restart/fallback handling, and a fake-binary test.
3. Wire `CTRA_ASR_ENGINE=apple-speech` / detection and emit `transcript.partial`
   over the existing WebSocket.
4. Compare WER, p95 and RSS against Whisper/Parakeet on the ten fixtures plus a
   real microphone session before making it a default.

## License / platform

Uses Apple's Speech framework and system-managed speech assets. macOS 27+ only;
the Linux/Docker path continues to use faster-whisper or sherpa-onnx.
