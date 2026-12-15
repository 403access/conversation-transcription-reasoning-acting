---
sidebar_position: 10
title: Ensemble transcription
description: Design for running multiple ASR models in parallel, optionally adding traditional engines as extra voters, and fusing their transcripts when latency and quality budgets justify it.
---

# Ensemble transcription

:::info Design only
Multi-model ensemble transcription is **not shipped**. This page records the
design, the measured evidence and the decision gates. Delivery work is tracked
in [T-09 · Ensemble ASR](/roadmap/ensemble) and its sub-roadmaps.
:::

## The question

Can CTRA run additional ASR models alongside the session's primary model —
including traditional non-Whisper engines such as Vosk/Kaldi or wav2vec2 —
fuse their outputs, and improve transcript quality **only when the measured
latency, memory and accuracy trade-off is good enough**?

Short answer: technically yes, because the runtime already pools and shares
model instances. The quality gain is real but modest with correlated Whisper
models, so the feature must be evidence-gated and opt-in rather than a default.

## Current state

- Each session resolves one `AsrSpec` and leases one transcriber from
  `ModelPool` (`ctra/asr/pool.py`, `ctra/runtime.py`).
- `SharedTranscriber` serialises decodes per model across sessions, so a model
  is loaded once and shared.
- Available engines today: `faster-whisper` (Whisper sizes), `sherpa-onnx`
  (Parakeet TDT 0.6B v3), `apple-speech` on macOS, and `mock`.
- The Accuracy page stores per-model results for 500 clips and 9 installed
  models, so offline fusion experiments do not need new audio or reference
  transcripts.

## What the 500-clip benchmark says

Measured on the 500-clip catalog (12 languages, 156 minutes of audio):

| Model | WER | p95 utterance | RTF | Failures |
| --- | ---: | ---: | ---: | ---: |
| `large-v3` | 9.8% | 9.5 s | 0.9× | 0 |
| `large-v3-turbo` | 10.1% | 7.3 s | 1.3× | 0 |
| `medium` | 11.6% | 5.0 s | 1.6× | 0 |
| `small` | 14.8% | 1.6 s | 4.8× | 0 |
| `parakeet-tdt-0.6b-v3` | 15.0% | 0.53 s | 21.1× | 0 |
| `apple-speech` | 16.3% | 0.28 s | 37.9× | 51 |
| `base` | 21.4% | 0.66 s | 13.9× | 0 |
| `tiny` | 28.5% | 0.61 s | 25.2× | 0 |
| `tiny.en` | 73.4% | 4.6 s | 10.3× | 0 |

Per-clip oracle WER — picking whichever candidate had the lowest WER on each
clip — is an **upper bound only**, because it uses the reference:

| Candidate pool | Oracle WER | Best single |
| --- | ---: | ---: |
| All 9 models | 7.27% | 9.8% |
| `large-v3` + `large-v3-turbo` + Parakeet | 8.00% | 9.8% |
| `large-v3` + `medium` + Parakeet + Apple | 7.65% | 9.8% |
| `large-v3-turbo` + Parakeet + Apple | 8.04% | 10.1% |
| `medium` + Parakeet + Apple | 8.50% | 11.6% |
| `small` + Parakeet + Apple | 9.06% | 14.8% |

Individual alternatives beat `large-v3` on 101–138 of 500 clips, but each
model's oracle headroom is only 0.8–1.35 WER points. Whisper sizes share
training data and errors, so real fusion will recover only part of the oracle
gain. A realistic ROVER ensemble should be expected to gain roughly **0.5–1.5
points**, not 2.5.

The useful signal for low latency is diversity at smaller sizes: the
`small` + Parakeet + Apple pool has an oracle of 9.06% while its slowest member
has a 1.6 s p95, whereas `large-v3` alone has a 9.5 s p95.

## “Traditional models”

If “traditional” means classic non-Whisper engines, none are integrated yet.
Candidate additions:

| Engine | Type | Strengths | Costs / caveats |
| --- | --- | --- | --- |
| **Vosk / Kaldi** | Classical hybrid DNN-HMM, streaming | Small, fast, streaming, easy CPU deployment | Lower standalone WER; accent/noise sensitivity; model licences vary by language pack |
| **wav2vec2 (ONNX or Torch)** | Self-supervised neural CTC | Good diversity from Whisper, strong on some accents | Adds ONNX runtime or Torch weight; model-specific licences; not streaming by default |
| **DeepSpeech** | Archived CTC | Historical only | Archived upstream; not recommended for new work |
| **PocketSphinx** | Classical HMM-GMM | Tiny, fully offline | Very low accuracy; research/demo only |

If “traditional” simply means additional existing models, the fastest path is
to fuse `large-v3-turbo`, `medium`, Parakeet and Apple Speech first and defer
new adapters until the fusion pipeline proves itself.

Any new engine follows the existing rules: optional extra, no network inference
at runtime, mock test path, no `auto` fallback, and a documented licence note
per model pack.

## Proposed architecture

### 1. Opt-in ensemble configuration

- Keep the current single-model setting (`asr_engine`, `asr_model`) unchanged
  and default.
- Add an optional ensemble list (`asr_ensemble: [model, ...]`) and/or a
  dedicated profile/engine id, so operators explicitly opt into the extra
  memory and latency.
- Each entry resolves to an `AsrSpec`; the primary model stays first in the
  list for deterministic tie-breaking and fallback.

### 2. Parallel transcription

- Acquire one `ModelLease` per candidate from `ModelPool` when a session
  starts or when the ensemble changes.
- On each closed utterance, call every candidate's `transcribe()` on the same
  16 kHz PCM with `asyncio.gather`, with:
  - per-model timeout (a slow model must not hold the utterance open forever),
  - failure isolation (a failed or missing model contributes no vote and is
    reported in metadata, never silently replaced by mock),
  - cancellation when a session closes or switches models.
- Acquiring models is lazy/pooled: two sessions using the same ensemble share
  the same underlying transcriber instances and the existing per-model
  semaphore.
- Expected wall-clock is the slowest candidate plus fusion; memory is the sum
  of resident models (Whisper `large-v3` ~5 GB, `large-v3-turbo` ~3 GB,
  `medium` ~2.6 GB, Parakeet ~0.64 GB by the resource catalogue).

### 3. Fusion

Start deterministic and offline-validated:

1. Normalise each candidate's text (case, punctuation, language handling).
2. Align words across candidates with a confusion network / ROVER-style
   aligner built on the existing WER alignment.
3. Weight votes by each model's measured benchmark WER (configurable, derived
   from `data/evals/asr.json`) and prefer agreement between independent
   families.
4. Break ties using per-word confidence where the adapter exposes it.
   Whisper exposes segment `avg_logprob`; Parakeet, Apple Speech and Vosk need
   adapter work to surface confidence. Until then, use deterministic ordering
   by model weight and then primary order.
5. Keep the primary model's text if fusion produces an empty result or
   disagrees with a strict length sanity check.

An LLM reconciliation pass (Ollama) is explicitly **out of scope** for the
default fusion: it adds latency, can hallucinate words and is hard to evaluate
against WER deterministically. It can be prototyped separately as an optional
post-processor.

### 4. Telemetry and diagnostics

- Each utterance records the fused transcript plus per-candidate text,
  latency, errors and the winning vote weight (subject to the protocol update
  and dashboard types in the same change).
- Debug logs and the dashboard show candidates only when debug detail is
  enabled; normal transcripts stay clean.
- Accuracy evaluation gains an ensemble mode so the same 500-clip harness can
  measure fused WER, latency, failure isolation and per-clip wins.

### 5. Resource and latency gates

An ensemble is only enabled for profiles whose measured budgets pass:

- **WER:** fused WER must beat the best single candidate on the tracked
  benchmark by a pre-agreed margin (provisional target: at least 0.5 absolute
  points, with no regression on the clean/language slices).
- **Latency:** p95 utterance latency must stay within the profile budget. A
  parallel ensemble's p95 is roughly the slowest candidate's p95 plus fusion;
  `large-v3`'s 9.5 s p95 makes it unsuitable for low-latency conversational
  profiles even without fusion.
- **Memory:** resource estimation and startup checks must account for every
  ensemble member's footprint; the dashboard must warn when the host cannot
  hold the stack.
- **Failure behaviour:** one missing/broken candidate degrades to the
  remaining candidates or the primary model with a visible note, never a
  session failure.

## Non-goals

- No default-on multi-model loading in CI or on constrained hosts.
- No cloud/hosted ASR candidates in the ensemble.
- No projected or hidden confidence scores in the dashboard that imply
  certainty the engines do not provide.
- No automatic model download inside the live transcription path.

## Simulation result (15 Dec 2026)

[`reports/asr-accuracy/2026-12-15`](https://github.com/403access/conversation-transcription-reasoning-acting/tree/main/reports/asr-accuracy/2026-12-15)
runs the weighted ROVER implementation over the stored 500-clip transcripts:

- quality pool (`large-v3` + turbo + Parakeet): 10.15% vs 9.79% best single —
  fails gate G0.
- balanced pool (`medium` + Parakeet + Apple): 11.25% vs 11.55% — marginal
  (+0.30 pt, below target).
- low-latency pool (`small` + Parakeet + Apple): **12.95% vs 14.77%**, a
  1.82-point gain — passes G0.

So the runtime supports any candidate list, but only the low-latency pool
should be recommended until fusion improves.

## Open questions

- Which traditional engine gives enough diversity on the 500-clip catalog to
  justify its adapter and model size? Vosk is the lowest-risk first candidate;
  wav2vec2 is the quality-first candidate.
- Do Parakeet/Apple/Vosk expose or allow usable word or segment confidence
  cheaply, or is weighted ROVER without confidence sufficient?
- Should the ensemble be a profile-level stack only, or also per-session
  settings in the dashboard?
- What is the right latency budget for live conversation versus recorded-audio
  replay, and should the two have separate ensemble profiles?

## Related documents

- [T-09 · Ensemble ASR roadmap](/roadmap/ensemble) and its sub-roadmaps:
  [fusion research](/roadmap/ensemble/fusion-research),
  [traditional engines](/roadmap/ensemble/traditional-engines),
  [parallel runtime](/roadmap/ensemble/parallel-runtime),
  [dashboard and profiles](/roadmap/ensemble/dashboard),
  [evaluation and rollout](/roadmap/ensemble/evaluation-rollout).
- [Testing](/testing) — the 500-clip accuracy catalog and scoring rules.
- [Architecture](/architecture) — `ModelPool`, runtime and engine flow.
- [Model options](/model-options) — adjacent STT alternatives and hardware notes.
