---
sidebar_position: 2
title: "E-2 · Traditional engines"
description: Evaluate and, if justified, add traditional non-Whisper ASR adapters as extra ensemble voters.
---

# E-2 · Traditional engines

**Goal:** determine whether a traditional/non-Whisper ASR engine adds enough
diversity or accuracy to the ensemble to justify its adapter, download and
memory cost; add the selected engine as an optional extra.

**Stage:** 🚧 In progress (Vosk optional adapter + real benchmark shipped; G1 fails) · **Owner:** core

Part of [T-09 · Ensemble ASR](./index.md). Detailed design:
[Ensemble transcription](/ensemble).

## Done when

- [x] Candidate engines (Vosk/Kaldi, wav2vec2/ONNX, others) are compared on
      licence, model size, streaming support, confidence support, adapter
      effort and standalone accuracy on the 500-clip catalog.
- [x] A recommendation is written (Vosk is lowest-risk first candidate;
      optional adapter built and evaluated, G1 failed on the 500-clip catalog).
- [x] The engine ships as an optional extra with mock-path tests, no runtime
      downloads and benchmark rows in the Accuracy page.
- [x] Its ensemble contribution is measured: Vosk small English beats
      `large-v3` on 1/500 clips and regresses the fused pool, so G1 fails.

## Tasks

### ENS-2.1 · Engine landscape and licence review — ✅

- [x] Verify current licences and redistribution terms for candidate model
      packs and runtime libraries (Vosk Apache-2.0; model pack noted in docs).
- [x] Check CPU/Apple Silicon support and packaging friction for each runtime
      (Vosk pinned to `vosk>=0.3.44,<0.3.45` for the macOS wheel; adapter loads the
      local model dir).
- [x] Record streaming and word-confidence capabilities (Vosk word timings
      exposed; CTRA streaming path not wired; no confidence voting yet).
- [x] Decide whether DeepSpeech/PocketSphinx are rejected outright as archived
      or too low-accuracy.

### ENS-2.2 · Candidate benchmark — ✅

- [x] Build an adapter for the strongest candidate (Vosk first; wav2vec2
      deferred because accuracy/diversity did not justify another runtime weight).
- [x] Run the same 500-clip harness, reporting WER, p95, RTF and failures
      (overall + per-language/profile slices in the archived result rows).
- [x] Compare its errors with `large-v3`, turbo and Parakeet to measure
      complementary wins, not just average WER.
- [x] Apply decision gate G1; Vosk small English fails (81.8% overall, 33.5%
      English, beats large-v3 on 1/500 clips), so no recommended pool uses it.

### ENS-2.3 · Optional adapter — ✅

- [x] Add the engine to the ASR catalogue and resource footprints.
- [x] Implement a `Transcriber` adapter following the existing optional-extra
      pattern; failures surface as errors, never as silent mock fallbacks.
- [x] Add model download/fetch documentation or script outside the runtime
      path (`make models-vosk` / `scripts/fetch_vosk.py`).
- [x] Add mock-path unit/integration coverage and availability checks.
- [x] Surface model availability in profiles and the resource planner.

### ENS-2.4 · Adapter evidence — ✅

- [x] Publish benchmark rows and licence/attribution notes.
- [x] Add the engine to the Accuracy catalogue if it is installed/available.
- [x] Feed measured WER weights into the ensemble fusion configuration
      (`DEFAULT_MODEL_WEIGHTS` Vosk weight 0.12).

## Acceptance criteria

- Existing installs keep the same default engines and downloads.
- The new engine is never auto-selected and never downloaded during a live
  session.
- Its benchmark result and ensemble contribution are reproducible and
  documented.

## Dependencies

- E-1 fusion research supplies the candidate pool and weighting approach.
- Existing engine rules in T-02 and profile availability in T-08.

## Risks

| Risk | Mitigation |
| --- | --- |
| Traditional engine accuracy is far below Whisper and hurts votes | Gate G1, weighted voting, per-slice evidence |
| Native/runtime dependency is heavy or platform-specific | Optional extra only; document platform support |
| Model pack licence is unclear | Verify before integration; prefer permissive packs |
| Adapter effort exceeds value | Stop after offline benchmark if diversity is not real |
