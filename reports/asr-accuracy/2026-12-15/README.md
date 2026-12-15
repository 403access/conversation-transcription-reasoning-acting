# Ensemble simulation, Vosk and German Cohere benchmark — 15 Dec 2026

Offline weighted-ROVER simulation over the stored 500-clip transcripts from
`data/evals/asr.json` (plus the German Cohere run). No audio or models were
loaded for the fusion table.

Commands:

```bash
uv run --project services/core python services/core/scripts/eval_ensemble.py \
  --json reports/asr-accuracy/2026-12-15/ensemble-simulation.json

uv run --project services/core --extra stt-vosk python services/core/scripts/eval_asr.py \
  --models vosk-model-small-en-us-0.15 --no-save \
  --json reports/asr-accuracy/2026-12-15/vosk-results.json

# Real German Cohere benchmark (253 German fixtures, 1.6 GB optional model):
make models-cohere
uv run --project services/core python services/core/scripts/eval_asr.py \
  --models cohere-transcribe-14-lang --language de --no-save \
  --json reports/asr-accuracy/2026-12-15/cohere-german-results.json
```

## German result: Apple Speech realtime pool 4.94% WER (target ≤5%)

With the improved fusion (word-token alignment, deletion votes,
insertion-confidence pruning, and German-calibrated weights) the opt-in
**Apple Speech-primary realtime pool**

**`apple-speech` + `cohere-transcribe-14-lang` + `large-v3-turbo` + `parakeet-tdt-0.6b-v3` + `medium`**

measured **4.94% WER on the 253 German fixtures** (best single
`large-v3-turbo` 7.00%, per-clip oracle 3.80%). Every member has RTF > 1 on
the stored benchmark (`apple 40.9×`, `cohere 4.8×`, `parakeet 21.3×`,
`turbo 1.4×`, `medium 1.7×`); parallel wall-clock is bounded by turbo/medium
(faster than real time on average, p95 ~4 s per utterance). It is available as
the `german-realtime` profile and Accuracy pool preset.

The accuracy-first German pool
**`large-v3` + `large-v3-turbo` + `apple-speech` + `cohere-transcribe-14-lang`**
measures **4.82% German WER** (best single `large-v3` 6.88%, oracle 3.63%) but
is not real time. Runtime applies the same German weights per utterance.

### Cohere Transcribe 14-lang German benchmark

| Model | WER (253 German clips) | p95 | RTF | Failures |
| --- | ---: | ---: | ---: | ---: |
| `cohere-transcribe-14-lang` | 7.71% | 2767 ms | 4.8× | 0 |

Cohere is an optional Apache-2.0 int8 ONNX model from sherpa-onnx (`make
models-cohere`; ~1.6 GB). Its raw German rows are archived in
`cohere-german-results.json`; it was not benchmarked on the non-German 247
clips in this run.

## Single-model Vosk result

| Model | WER (500 clips) | WER (170 English clips) | p95 | RTF | Failures |
| --- | ---: | ---: | ---: | ---: | ---: |
| vosk-model-small-en-us-0.15 | 81.8% | 33.5% | 1482 ms | 7.0× | 0 |

Vosk only beats `large-v3` on 1 of 500 clips (6 ties). With deletion voting and
insertion-confidence pruning at its weight of 0.12, the `large-v3` + Parakeet
+ Vosk pool returns 9.79% WER — neutral versus `large-v3` (the earlier unpruned
prototype regressed to 20.05%), so gate G1 still fails because Vosk adds no
useful diversity.

## ROVER pools

Fusion uses word-token alignment with readable punctuation preservation,
weighted deletion votes, insertion pruning below 50% of candidate weight, and
language-calibrated weights (German overrides `apple-speech=0.85`,
`cohere-transcribe-14-lang=1.45`, `large-v3-turbo=0.68`,
`parakeet-tdt-0.6b-v3=1.0`, `medium=0.85`). The German pools cover the 253
common German fixtures; all other pools cover 500 clips.

| Pool | Best single | ROVER | Oracle | Gain | Clips | Overall G0 (≥0.5 pt gain) |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| quality: large-v3 + turbo + Parakeet | 9.79% | 9.21% | 8.00% | +0.58 pt | 500 | ✅ passes overall |
| balanced: medium + Parakeet + Apple | 11.55% | 9.99% | 8.50% | +1.56 pt | 500 | ✅ passes overall |
| low-latency: small + Parakeet + Apple | 14.77% | 11.61% | 9.06% | +3.16 pt | 500 | ✅ passes overall |
| **german-realtime: Apple + Cohere + turbo + Parakeet + medium** | 7.00% | **4.94%** | 3.80% | **+2.06 pt** | 253 | ✅ German target ≤5% |
| german: large-v3 + turbo + Apple + Cohere | 6.88% | 4.82% | 3.63% | +2.06 pt | 253 | ✅ accuracy-first ≤5% |
| english-vosk: large-v3 + Parakeet + Vosk | 9.79% | 9.86% | 8.68% | −0.07 pt | 500 | ❌ fails (Vosk neutral/regresses) |
| all models (full-coverage) | 9.79% | 9.17% | 7.27% | +0.62 pt | 500 | ✅ passes overall |

Conclusion: fusion beats the best single model on the full-coverage pools and
both German pools reach the ≤5% target. The `german-realtime` pool is
Apple-Speech-primary with every member faster than real time by RTF; the
accuracy-first `german` pool is slower but slightly lower WER. Vosk still adds
no gain. Some small language slices remain below their best single in
individual languages; see `docs/docs/ensemble.md` for caveats. Raw pool results
are in `ensemble-simulation.json`.
