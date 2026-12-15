---
sidebar_position: 1
title: "E-1 · Fusion research"
description: Quantify achievable ensemble WER gains offline before building runtime code.
---

# E-1 · Fusion research

**Goal:** measure whether fusing candidate transcripts actually improves WER on
the existing 500-clip catalog, with reproducible evidence and explicit caveats.

**Stage:** 🚧 In progress (offline simulation shipped) · **Owner:** quality + core

Part of [T-09 · Ensemble ASR](./index.md). Detailed design:
[Ensemble transcription](/ensemble).

## Done when

- [x] Baseline single-model results and per-clip oracle bounds are recorded for
      the 500-clip catalog.
- [x] A deterministic weighted-ROVER simulation runs over stored candidate
      transcripts and reports fused WER, oracle bounds and profile/language
      slices via `scripts/eval_ensemble.py` and the Accuracy Ensemble tab.
- [x] Candidate pools are compared (quality-first, balanced, low-latency,
      Vosk-diverse and all-model) and a recommendation is written with
      reproduction commands.
- [x] The experiment result is archived in `reports/` and linked from the docs.

## Tasks

### ENS-1.1 · Baseline and oracle analysis — 🚧 (per-slice oracle pending)

- [x] Run the 9-model benchmark over 500 clips.
- [x] Compute oracle upper bounds per candidate pool.
- [x] Record per-model WER, p95, RTF and failures.
- [ ] Add per-slice oracle analysis (language, profile, speaker count, duration)
      so gains are not hidden by the dominant German slice.

### ENS-1.2 · Offline ROVER simulation — 🚧

- [x] Build a script that loads stored rows from `data/evals/asr.json` without
      re-running models.
- [x] Align candidate words with deterministic edit-distance alignment and
      normalised word/punctuation tokenisation.
- [ ] Vote with configurable weights (uniform, inverse-WER, family-aware);
      inverse-WER weights are implemented, uniform/family CLI modes pending.
- [x] Handle insertions/deletions, punctuation/case normalisation, empty/failed
      candidates and tie-breaking deterministically.
- [ ] Report fused WER vs best single (done) plus explicit per-model vote
      contribution and help/hurt clip counts (pending).

### ENS-1.3 · Candidate pools and confidence study — 🚧

- [x] Compare quality-first (`large-v3` + turbo + Parakeet), balanced
      (`medium` + Parakeet + Apple), low-latency (`small` + Parakeet + Apple)
      and Vosk-diverse pools.
- [ ] Check whether Whisper's segment `avg_logprob` improves voting over
      WER-weighted voting.
- [ ] Document which engines expose usable confidence and what adapter work is
      needed for those that do not.
- [x] Decide whether LLM-based reconciliation stays a separate experiment
      (kept out of default fusion).

### ENS-1.4 · Report and recommendation — ✅

- [x] Write a dated report with method, tables, caveats and reproduction
      commands.
- [x] State whether G0 passes for each pool and which pools should proceed to
      runtime work (updated after deletion/insertion and language-calibrated
      voting: quality 9.21%, balanced 9.99%, low-latency 11.61%, all 9.17%,
      Vosk 9.86%, German realtime Apple pool 4.94% and accuracy-first German
      4.82% on 253 German fixtures).
- [x] Link the report from `docs/docs/ensemble.md` and the Accuracy docs.

## Acceptance criteria

- A fresh run of the offline script reproduces the published fused WER numbers
  within rounding.
- The report separates oracle upper bounds from achievable fusion results.
- No runtime/UI code is required to complete this phase.

## Dependencies

- Accuracy catalog and stored evaluation rows from T-02/T-06.

## Risks

| Risk | Mitigation |
| --- | --- |
| Fusion looks good only because of one language or easy slice | Per-slice tables and regression checks |
| ROVER alignment is slow or brittle on long transcripts | Bound clip length, test alignment on all 500 transcripts |
| Oracle numbers are mistaken for achievable gains | Separate tables and explicit labels |
