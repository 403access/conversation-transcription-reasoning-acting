---
sidebar_position: 2
title: "E-2 · Traditional engines"
description: Evaluate and, if justified, add traditional non-Whisper ASR adapters as extra ensemble voters.
---

# E-2 · Traditional engines

**Goal:** determine whether a traditional/non-Whisper ASR engine adds enough
diversity or accuracy to the ensemble to justify its adapter, download and
memory cost; add the selected engine as an optional extra.

**Stage:** 💭 Exploring · **Owner:** core

Part of [T-09 · Ensemble ASR](./index.md). Detailed design:
[Ensemble transcription](/ensemble).

## Done when

- [ ] Candidate engines (Vosk/Kaldi, wav2vec2/ONNX, others) are compared on
      licence, model size, streaming support, confidence support, adapter
      effort and standalone accuracy on the 500-clip catalog.
- [ ] A recommendation is written before writing production adapter code.
- [ ] If selected, the engine ships as an optional extra with mock-path tests,
      no runtime downloads and benchmark rows in the Accuracy page.
- [ ] Its ensemble contribution is measured: does it beat or complement the
      existing pool on any slice?

## Tasks

### ENS-2.1 · Engine landscape and licence review — 💭

- [ ] Verify current licences and redistribution terms for candidate model
      packs and runtime libraries.
- [ ] Check CPU/Apple Silicon support and packaging friction for each runtime.
- [ ] Record streaming and word-confidence capabilities.
- [ ] Decide whether DeepSpeech/PocketSphinx are rejected outright as archived
      or too low-accuracy.

### ENS-2.2 · Candidate benchmark — 💭

- [ ] Build a throwaway adapter or offline scorer for the strongest candidate
      (Vosk first; wav2vec2 if quality justifies the runtime weight).
- [ ] Run the same 500-clip harness, reporting WER, p95, RTF and failures by
      language/profile/speaker count.
- [ ] Compare its errors with `large-v3`, turbo and Parakeet to measure
      complementary wins, not just average WER.
- [ ] Apply decision gate G1; stop if it adds no useful diversity.

### ENS-2.3 · Optional adapter — 💭

- [ ] Add the engine to the ASR catalogue and resource footprints.
- [ ] Implement a `Transcriber` adapter following the existing optional-extra
      pattern; failures surface as errors, never as silent mock fallbacks.
- [ ] Add model download/fetch documentation or script outside the runtime
      path.
- [ ] Add mock-path unit/integration coverage and availability checks.
- [ ] Surface model availability in profiles and the resource planner.

### ENS-2.4 · Adapter evidence — 💭

- [ ] Publish benchmark rows and licence/attribution notes.
- [ ] Add the engine to the Accuracy catalogue if it is installed/available.
- [ ] Feed measured WER weights into the ensemble fusion configuration.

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
