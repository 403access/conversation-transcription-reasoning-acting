---
sidebar_position: 10
title: Ensemble transcription
description: Opt-in parallel multi-model ASR with weighted ROVER fusion, optional traditional engines, diagnostics and offline accuracy comparison.
---

# Ensemble transcription

:::info Opt-in prototype
Multi-model ensemble transcription is implemented as an **opt-in** setting
(`asr_ensemble`): the primary model plus up to four candidate models run in
parallel and fuse with weighted ROVER. It is off by default, never downloads
models at runtime, and keeps the single-model path unchanged. Delivery work is
tracked in [T-09 · Ensemble ASR](/roadmap/ensemble) and its sub-roadmaps.
:::

## The question

Can CTRA run additional ASR models alongside the session's primary model —
including traditional non-Whisper engines such as Vosk/Kaldi — fuse their
outputs, and improve transcript quality **only when the measured latency,
memory and accuracy trade-off is good enough**?

Short answer: technically yes. With word-token alignment, weighted deletion
votes, insertion-confidence pruning and language-calibrated weights, the
quality, balanced and low-latency pools beat their best single models on the
tracked 500-clip catalog, and the opt-in **Apple-Speech-primary German realtime
pool reaches 4.94% WER** on the 253 German fixtures (target ≤5%). Vosk adds no gain and some small language
slices still regress, so the feature stays opt-in and evidence-gated rather
than a default.

## Current state

- Each session resolves one primary `AsrSpec` and an optional ordered
  `asr_ensemble` list (up to four candidates). Single-model sessions still
  lease one transcriber and behave exactly as before.
- Every non-Apple/non-Vosk candidate is leased from `ModelPool`
  (`ctra/asr/pool.py`) so sessions share one model instance and decode slot per
  model; Apple Speech and Vosk use per-session instances. All leases are
  released on settings swap, degradation, eviction and shutdown.
- `EnsembleTranscriber` (`ctra/asr/ensemble.py`) runs candidates on the same
  PCM with `asyncio.gather` and a per-model timeout
  (`asr_ensemble_timeout_s`, default 30 s). Failed, slow or unavailable
  candidates contribute no vote and are reported with an error.
- `fuse_candidates` (`ctra/asr/fusion.py`) is a deterministic pure weighted
  ROVER implementation: word-token alignment (with punctuation kept for
  display), inverse-WER model weights with German-calibrated overrides
  (`apple-speech=0.85`, `cohere-transcribe-14-lang=1.45`,
  `large-v3-turbo=0.68`, `parakeet-tdt-0.6b-v3=1.0`, `medium=0.85`),
  weighted deletion votes, insertion-confidence pruning at 50% support,
  primary-first tie-breaking, and a fallback to a successful candidate when the
  primary is empty or failed. If every candidate fails, the utterance error
  path is unchanged and visible.
- Optional engines available: `faster-whisper` (Whisper sizes), `sherpa-onnx`
  (Parakeet TDT 0.6B v3), `apple-speech` on macOS, `vosk` (traditional
  Kaldi voter, English-only), `cohere-transcribe` (Cohere Transcribe 14-lang,
  Apache-2.0 ONNX via sherpa-onnx, 1.6 GB optional) and `mock`.
- The Accuracy page has an **Ensemble** tab that replays stored evaluation rows
  through the same fusion function without loading audio or models, and the
  transcript-detail sidebar shows per-candidate diagnostics, including latency,
  weight, errors and whether each candidate matches the final text.

## Enabling and rolling back

Session settings (dashboard **Settings → Ensemble candidates**) and custom
profiles accept `asr_ensemble: ["model", ...]`. Process defaults use:

```bash
export CTRA_ASR_MODEL=small
export CTRA_ASR_ENSEMBLE=parakeet-tdt-0.6b-v3,apple-speech
export CTRA_ASR_ENSEMBLE_TIMEOUT_S=30
```

German realtime pool (Apple Speech primary; requires `make native-build`,
`sherpa-onnx`, and `make models-cohere`):

```bash
export CTRA_ASR_ENGINE=apple-speech
export CTRA_ASR_MODEL=apple-speech
export CTRA_ASR_LANGUAGE=de
export CTRA_ASR_ENSEMBLE=cohere-transcribe-14-lang,large-v3-turbo,parakeet-tdt-0.6b-v3,medium
```

This is also shipped as the opt-in **`german-realtime`** profile. All members
have RTF > 1 on the stored benchmark (Apple 40.9×, Cohere 4.8×, Parakeet
21.3×, turbo 1.4×, medium 1.7×), though parallel wall-clock is bounded by
turbo/medium p95 (~4 s per utterance) and live parallel memory/latency still
need measurement. The accuracy-first German pool
(`large-v3` + turbo + Apple + Cohere) measures 4.82% but is not real time.

When the session/utterance language is German (`de`), fusion applies the
calibrated overrides above; other languages use global inverse-WER weights.

The primary model is always `asr_model` (or the `asr_engine` model); it stays
first for tie-breaking. Unknown/unavailable candidates are skipped with a
runtime note instead of silently becoming mock engines. Changing
`asr_ensemble` rebuilds the session transcriber and releases the removed model
leases. To roll back, clear the list in settings, send
`{"settings": {"asr_ensemble": []}}` through `control.update_settings`, or
unset `CTRA_ASR_ENSEMBLE`; the session returns to the primary model without
restarting unrelated sessions. Extra pooled models are unloaded by normal idle
eviction.

See [Configuration](/configuration) for the environment/settings reference and
[Protocol](/protocol) for `/api/eval/asr/ensemble` and utterance diagnostics.

## What the 500-clip benchmark says

Measured on the 500-clip catalog (12 languages, 156 minutes of audio) from the
stored `data/evals/asr.json` run:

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
| `base.en` | 72.9% | 7.0 s | 6.8× | 0 |
| `vosk-model-small-en-us-0.15` | 81.8% | 1.5 s | 7.0× | 0 |
| `cohere-transcribe-14-lang` (253 German clips) | 7.71% | 2.77 s | 4.8× | 0 |

Per-clip oracle WER — picking whichever candidate had the lowest WER on each
clip — is an **upper bound only**, because it uses the reference:

| Candidate pool | Oracle WER | Best single |
| --- | ---: | ---: |
| All models | 7.27% | 9.8% |
| `large-v3` + `large-v3-turbo` + Parakeet | 8.00% | 9.8% |
| `medium` + Parakeet + Apple | 8.50% | 11.6% |
| `small` + Parakeet + Apple | 9.06% | 14.8% |
| `large-v3` + Parakeet + Vosk | 8.68% | 9.8% |
| German: `large-v3` + turbo + Apple + Cohere (253 clips) | 3.63% | 6.88% |

Individual alternatives beat `large-v3` on 101–138 of 500 clips, but each
model's oracle headroom is only 0.8–1.35 WER points. Whisper sizes share
training data and errors, so real fusion recovers only part of the oracle
gain.

The useful signal for low latency is diversity at smaller sizes: the
`small` + Parakeet + Apple pool has an oracle of 9.06% while its slowest member
has a 1.6 s p95, whereas `large-v3` alone has a 9.5 s p95.

## Weighted ROVER simulation (15 Dec 2026)

[`reports/asr-accuracy/2026-12-15`](https://github.com/403access/conversation-transcription-reasoning-acting/tree/main/reports/asr-accuracy/2026-12-15)
runs the production `fuse_candidates` implementation over the stored 500-clip
transcripts, without loading audio or models. Reproduce it with:

```bash
uv run --project services/core python services/core/scripts/eval_ensemble.py \
  --json reports/asr-accuracy/2026-12-15/ensemble-simulation.json
```

This run uses word-token alignment with readable punctuation display, deletion
votes that remove words omitted by the weighted majority, insertion-confidence
pruning (`INSERTION_CONFIDENCE = 0.5`) so inserted words absent from the primary
need at least half of total candidate weight, and German-calibrated weights.
The `german` pool covers the 253 German fixtures where all four candidates have
rows (Cohere was evaluated on the German slice); full-coverage pools cover 500.

| Pool | Best single | ROVER | Oracle | Gain | Clips | Overall G0 (≥0.5 pt gain) |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| quality: `large-v3` + turbo + Parakeet | 9.79% | **9.21%** | 8.00% | +0.58 pt | 500 | ✅ passes overall |
| balanced: `medium` + Parakeet + Apple | 11.55% | **9.99%** | 8.50% | +1.56 pt | 500 | ✅ passes overall |
| low-latency: `small` + Parakeet + Apple | 14.77% | **11.61%** | 9.06% | +3.16 pt | 500 | ✅ passes overall |
| **german-realtime:** Apple + Cohere + turbo + Parakeet + medium | 7.00% | **4.94%** | 3.80% | **+2.06 pt** | 253 | ✅ German target ≤5% |
| german: `large-v3` + turbo + Apple + Cohere | 6.88% | **4.82%** | 3.63% | +2.06 pt | 253 | ✅ accuracy-first ≤5% |
| `large-v3` + Parakeet + Vosk | 9.79% | 9.86% | 8.68% | −0.07 pt | 500 | ❌ fails (Vosk neutral/regresses) |
| all models (full-coverage) | 9.79% | 9.17% | 7.27% | +0.62 pt | 500 | ✅ passes overall |

Conclusion: the improved fusion turns the earlier regressions into gains for
the full-coverage pools and the **Apple-Speech-primary `german-realtime` pool
meets the ≤5% German WER target at 4.94%** (vs 7.00% best single `turbo`,
oracle 3.80%); the accuracy-first German pool reaches 4.82% but is slower.
Vosk no longer pollutes but adds no gain so gate G1 still fails for that model
pack. Slice caveats remain: a few small language slices (for example Japanese,
Chinese, Dutch, Polish) still regress versus the best single model in their
slice; do not treat overall WER as a guarantee for every language. The raw
results are in `ensemble-simulation.json`.

The same comparison is available interactively on the Accuracy page's
**Ensemble** tab: choose preset pools or a custom candidate list/primary,
compare ROVER, best-single and oracle WER, inspect profile/language breakdowns,
and drill into per-clip fused, reference and candidate transcripts.

## Traditional engines: Vosk/Kaldi

Vosk is integrated as the first traditional, non-Whisper voter:

- Optional extra `stt-vosk`, pinned to `vosk>=0.3.44,<0.3.45` so macOS keeps a
  wheel; `make models-vosk` downloads the ~41 MB
  `vosk-model-small-en-us-0.15` model outside the runtime path.
- `VoskTranscriber` (`ctra/asr/vosk.py`) lazy-imports `vosk`, loads the local
  model directory, returns word timings and runs decode in a worker thread.
  Failures surface as errors; missing package/model is detected in engine and
  catalogue availability rather than silently replaced in a live path.
- The model is English-only and currently has a per-segment adapter (not wired
  into CTRA's streaming partial path). It is never auto-selected.
- It appears in `/api/models`, the Accuracy catalogue, resource detection and
  the session ensemble candidate picker when installed.

### Real Vosk benchmark (15 Dec 2026)

The optional `vosk-model-small-en-us-0.15` adapter was benchmarked on the same
500-clip harness (`scripts/eval_asr.py --models vosk-model-small-en-us-0.15`),
with raw rows archived at
[`reports/asr-accuracy/2026-12-15/vosk-results.json`](https://github.com/403access/conversation-transcription-reasoning-acting/blob/main/reports/asr-accuracy/2026-12-15/vosk-results.json):

| Model | WER (all 500) | WER (170 English clips) | p95 utterance | RTF | Failures |
| --- | ---: | ---: | ---: | ---: | ---: |
| `vosk-model-small-en-us-0.15` | 81.8% | 33.5% | 1.48 s | 7.0× | 0 |

Even restricted to English clips, Vosk is 33.5% WER against 12.1% for
`large-v3` and 14.6% for Parakeet; across all 500 clips it only beats
`large-v3` on 1 clip (6 ties). With insertion-confidence pruning and its
measured inverse-WER weight (0.12), the `large-v3` + Parakeet + Vosk pool
returns to **9.79%** — no regression versus `large-v3`, but no gain either
(effectively ignored). Gate G1 fails for this pack: keep the adapter as an
optional diagnostic/experimental voter, do not recommend it in ensemble
profiles, and note that the earlier 20.05% regression motivated the
insertion-threshold improvement.

Other traditional options considered, but not integrated:

| Engine | Type | Strengths | Costs / caveats |
| --- | --- | --- | --- |
| **wav2vec2 (ONNX or Torch)** | Self-supervised neural CTC | Good diversity from Whisper, strong on some accents | Adds ONNX runtime or Torch weight; model-specific licences; not streaming by default |
| **DeepSpeech** | Archived CTC | Historical only | Archived upstream; not recommended for new work |
| **PocketSphinx** | Classical HMM-GMM | Tiny, fully offline | Very low accuracy; research/demo only |

## Cohere Transcribe 14-lang (German ensemble candidate)

`cohere-transcribe` is an optional engine backed by the Apache-2.0
`cohere-transcribe-14-lang-int8` ONNX model through the existing
`sherpa-onnx` extra (`make models-cohere`, ~1.6 GB, no runtime download).
`CohereTranscriber` (`ctra/asr/cohere.py`) decodes 16 kHz PCM with per-request
language (`de` for German) and never auto-downloads.

On the 253-clip German slice it measured **7.71% WER** standalone (p95 2.77 s,
RTF 4.8×, 0 failures), archived in
[`reports/asr-accuracy/2026-12-15/cohere-german-results.json`](https://github.com/403access/conversation-transcription-reasoning-acting/blob/main/reports/asr-accuracy/2026-12-15/cohere-german-results.json).
It was not evaluated on the non-German 247 clips. Fusing it with the Apple
Speech-primary fast pool (`apple-speech` + Cohere + `large-v3-turbo` +
`parakeet-tdt-0.6b-v3` + `medium`) and German-calibrated weights gives
**4.94% German WER** — the opt-in Apple realtime target ≤5% result. It is
available as an ensemble candidate in `/api/models`, the `german-realtime`
profile, and the Accuracy Ensemble tab (`german-realtime` and `german` presets);
when absent the runtime skips it with a note.

## Implemented architecture

### 1. Opt-in ensemble configuration

- Keep the current single-model setting (`asr_engine`, `asr_model`) unchanged
  and default.
- Optional `asr_ensemble` list on session settings, profiles and
  `CTRA_ASR_ENSEMBLE`; duplicates/blank entries are cleaned, capped at four
  candidates, and primary-first order is preserved.
- Each entry resolves to an `AsrSpec`; the primary model stays first for
  deterministic tie-breaking and fallback.

### 2. Parallel transcription

- Acquire one `ModelLease` per pooled candidate from `ModelPool` when a session
  starts or when the ensemble changes; Apple Speech and Vosk keep per-session
  instances.
- On each closed utterance, call every candidate's `transcribe()` on the same
  16 kHz PCM with `asyncio.gather` and a per-model timeout.
- Failure isolation: a failed, slow or missing model contributes no vote and is
  recorded in candidate metadata; it is never silently replaced by mock.
- Cancellation when a session closes or switches models releases all leases;
  `SharedTranscriber` keeps existing per-model decode serialization.

### 3. Fusion

- Tokenise with `\w+` word keys matching WER semantics (so hyphenated and
  apostrophe compounds cannot skew slots) while attaching adjacent punctuation
  to display tokens for readable output.
- Align words across candidates with deterministic edit-distance alignment
  against the evolving consensus, accumulate weighted token votes plus weighted
  deletion votes per slot, and break ties by primary-first order then weight.
  Deletion wins only when strictly heavier than the best token; ties keep the
  word.
- Inserted slots absent from the primary need at least 50% of total valid
  candidate weight (`INSERTION_CONFIDENCE`) to survive, so single weak
  candidates cannot inject spurious words.
- Weights come from the 500-clip benchmark via `DEFAULT_MODEL_WEIGHTS` (with
  per-language overrides such as German apple/Cohere calibration) and can be
  overridden on `EnsembleTranscriber`.
- If the primary candidate fails or is empty, a successful candidate can still
  produce the transcript; when all candidates fail, the runtime's existing
  visible ASR degradation path handles the error.

An LLM reconciliation pass (Ollama) is explicitly **out of scope** for the
default fusion: it adds latency, can hallucinate words and is hard to evaluate
against WER deterministically.

### 4. Telemetry and diagnostics

- Each ensemble utterance persists `fusion: "rover"` and `candidates` (model,
  text, weight, error, latency) alongside the fused text. Older databases are
  migrated automatically and non-ensemble utterances keep `NULL` metadata.
- `utterance.final` includes the persisted metadata on the utterance and repeats
  `fusion`/`candidates` at the event top level for compatibility.
- Normal transcript rows stay clean except for a compact ensemble badge. The
  transcript-detail sidebar shows every candidate's text, latency, weight,
  primary/failed/matches/differs state and error.

### 5. Resource and latency gates

An ensemble is only recommended for profiles whose measured budgets pass:

- **WER:** fused WER must beat the best single candidate on the tracked
  benchmark by a pre-agreed margin (provisional target: at least 0.5 absolute
  points, with no regression on the clean/language slices).
- **Latency:** p95 utterance latency must stay within the profile budget. A
  parallel ensemble's p95 is roughly the slowest candidate's p95 plus fusion;
  `large-v3`'s 9.5 s p95 makes it unsuitable for low-latency conversational
  profiles even without fusion.
- **Memory:** resource estimation and startup checks must account for every
  ensemble member's footprint; the dashboard must warn when the host cannot
  hold the stack. Combined-stack preflight estimation is still pending; the
  runtime is opt-in and caps candidates at four.
- **Failure behaviour:** one missing/broken candidate degrades to the remaining
  candidates or the primary model with a visible note, never a session failure.

## Non-goals

- No default-on multi-model loading in CI or on constrained hosts.
- No cloud/hosted ASR candidates in the ensemble.
- No projected or hidden confidence scores in the dashboard that imply
  certainty the engines do not provide.
- No automatic model download inside the live transcription path.

## Open questions

- Do Parakeet/Apple/Vosk expose or allow usable word or segment confidence
  cheaply, or is weighted ROVER without confidence sufficient? Whisper's
  segment `avg_logprob` is not wired into voting yet.
- Should German-calibrated weights and the Cohere candidate be extended to
  other languages, and should Cohere be benchmarked on the non-German 47%?
- What is the right latency budget for live conversation versus recorded-audio
  replay, and should the two have separate ensemble profiles?
- Should a built-in opt-in low-latency ensemble profile ship once live
  parallel wall-clock and memory measurements are recorded?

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
