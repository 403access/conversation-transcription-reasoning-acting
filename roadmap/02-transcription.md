---
sidebar_position: 2
title: "T-02 · Transcribe"
description: Local speech-to-text with sane latency and graceful failure.
---

# T-02 · Transcribe

**Goal:** turn each closed utterance into text with a local Whisper model, keep
latency predictable, and never take the session down when a model fails.

**Stage:** ✅ Shipped (baseline) · **Owner:** core

## Done when

- [x] Segments are transcribed by faster-whisper on the host, with no network
      inference.
- [x] Model loading is lazy, cached per process and safe under concurrency.
- [x] Failures degrade to the mock engine with a visible reason.
- [x] Language and model are per-session settings.
- [x] ASR latency is recorded on every utterance.
- [x] Recorded audio can be replayed and benchmarked across Whisper model sizes.

## Tasks

### TRA-1 · faster-whisper adapter — ✅

- [x] Lazy `WhisperModel` construction in a thread.
- [x] `device=auto`, `compute_type=int8`, CPU retry on load failure.
- [x] Disable cross-utterance conditioning to avoid runaway context.
- [x] Concatenate segment text and record detected language.
- [x] Close/replace the model when the session model changes.

### TRA-2 · Mock and degradation — ✅

- [x] Deterministic phrase cycle for CI and offline demos.
- [x] Detect `faster_whisper` availability at startup.
- [x] Emit `asr.status` with `degraded: true` on runtime failure.
- [x] Keep segmentation and event emission identical in mock mode.

### TRA-3 · Accuracy harness — ✅

- [x] Curate three local audio fixtures (clean, accented, noisy) with reference
      transcripts.
- [x] Compute WER per model size in a `make eval-asr` target.
- [x] Record latency percentiles per fixture.
- [x] Publish the table in the docs and use it to set defaults.
- [ ] Gate releases on WER and p95 latency budgets.

Fixtures are ten 45-second clips: seven scenes from US public-domain films
whose YouTube uploads carry human-written English subtitles, plus three windows
from the AMI Meeting Corpus (CC BY 4.0) with manual word-level transcripts. A
human reference means the harness never scores a model against another model.
Three candidate film uploads were discarded: two had AI re-dubbed audio that
did not match the captions, one shipped a translated subtitle pack. Screening is
scripted (`discover_asr_fixtures.py`, `find_fixture_windows.py`,
`screen_asr_fixture.py`), the AMI clips are rebuilt by
`fetch_ami_fixtures.py`, and the results are shown on the dashboard's Accuracy
page. See `docs/docs/testing.md` for the fixture table, the tools and the
measured WER.

### TRA-10 · Recorded-audio benchmark — ✅

- [x] Persist raw session PCM before segmentation.
- [x] Re-segment the saved audio and transcribe each segment with every
      requested model.
- [x] Report aggregate and per-segment latency, p50/p95 and realtime factor.
- [x] Compute WER when an operator supplies a reference transcript.
- [x] Persist benchmark results with the session and show them in the dashboard.
- [x] Run the same harness from `make eval-asr` over the TRA-3 fixtures.

### TRA-4 · Partial transcripts — ⏳ Next

- [ ] Decode a growing buffer every ~800 ms while speech continues.
- [ ] Emit `utterance.partial` events with a stable utterance id.
- [ ] Replace partial text with the final result on `utterance.final`.
- [ ] Cancel in-flight partial decodes when the utterance closes.
- [ ] Keep the dashboard's final-only mode as a fallback.

### TRA-5 · Hallucination and silence guards — ⏳ Next

- [ ] Reject transcripts with low `no_speech_prob` confidence.
- [ ] Filter repeated-token loops and known whisper boilerplate.
- [ ] Drop empty or punctuation-only results silently.
- [ ] Add regression tests using silence and pure noise segments.

### TRA-6 · Speaker diarization — 💭 Exploring

- [ ] Evaluate a local diarization model (e.g. pyannote) on 16 kHz segments.
- [x] Add `speaker` to the utterance schema with a stable local label.
- [x] Show speaker colours in the transcript.
- [ ] Decide whether diarization is per-utterance or session-wide.

### TRA-8 · German and multilingual — ✅

- [x] Default to the multilingual `base` checkpoint instead of `tiny.en`.
- [x] Per-session language including German and auto-detect.
- [x] Persist the detected language on every utterance for reasoning.
- [x] German mock phrases and German mock reasoning for deterministic tests.
- [x] Warn in the UI when an English-only model is chosen.
- [ ] Per-language WER fixtures for German (extends TRA-3).
- [ ] Language-aware punctuation/capitalisation review for German.

### TRA-7 · Model manager — ⏳ Next

- [ ] `ctra models list|pull|remove` CLI for whisper checkpoints.
- [ ] Show download size and cache location in the dashboard.
- [ ] Pre-flight check before switching a live session's model.
- [ ] Document GPU acceleration for Metal and CUDA.

### TRA-9 · Unified audio model — 💭 Exploring

Evaluate [LFM3-Audio-2B](https://huggingface.co/LiquidAI/LFM3-Audio-2B) as one
local model for transcription, reasoning and speech output instead of the
faster-whisper + Ollama + TTS stack. The 2B model covers 18 speech languages
(including German), consumes 16 kHz audio through a causal streaming encoder,
and emits text, tool calls or 24 kHz speech; GGUF, 4-bit MLX and ONNX
checkpoints exist. Voice chat and reasoning are English-only today and the model
card does not recommend it for complex multi-step reasoning, so this stays a
candidate rather than a replacement.

- [ ] Benchmark ASR WER and latency on the TRA-3 fixtures against `base`/`small`.
- [ ] Prototype an MLX or llama.cpp adapter behind a new engine, not as a
      faster-whisper model id.
- [ ] Compare tool-call output with the fenced-JSON action contract and keep the
      existing allowlist validation.
- [ ] Measure unified-model memory and time-to-first-token on Apple Silicon.
- [ ] Review the LFM Open License v1.0 and packaging before committing to it.
- [ ] Decide with TRA-3/REA-7 data and keep Whisper as the fallback.

## Related roadmap

Multi-model transcription with traditional engines and quality-gated fusion is
tracked as a separate high-level task: [T-09 · Ensemble ASR](./09-ensemble/index.md).

## Dependencies

- Requires CAP-3 segmentation.
- Partial transcripts (TRA-4) unlock faster perceived latency without changing
  the final event contract.

## Risks

| Risk | Mitigation |
| --- | --- |
| First-use download blocks the first utterance | Pre-flight check and download progress UI |
| Large models exceed laptop memory | Default to `tiny.en`; warn on `medium`+ |
| Whisper hallucinates on silence | TRA-5 guards and segmenter minimum speech |
