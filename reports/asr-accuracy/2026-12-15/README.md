# Ensemble simulation and Vosk benchmark — 15 Dec 2026

Offline weighted-ROVER simulation over the stored 500-clip, 11-model
transcripts from `data/evals/asr.json`. No audio or models were loaded for the
fusion table. The Vosk row comes from a real 500-clip run with the optional
`vosk-model-small-en-us-0.15` adapter; its raw rows are in
`vosk-results.json`.

Commands:

```bash
uv run --project services/core python services/core/scripts/eval_ensemble.py \
  --json reports/asr-accuracy/2026-12-15/ensemble-simulation.json

uv run --project services/core --extra stt-vosk python services/core/scripts/eval_asr.py \
  --models vosk-model-small-en-us-0.15 --no-save \
  --json reports/asr-accuracy/2026-12-15/vosk-results.json
```

## Single-model Vosk result

| Model | WER (500 clips) | WER (170 English clips) | p95 | RTF | Failures |
| --- | ---: | ---: | ---: | ---: | ---: |
| vosk-model-small-en-us-0.15 | 81.8% | 33.5% | 1482 ms | 7.0× | 0 |

Vosk only beats `large-v3` on 1 of 500 clips (6 ties). With deletion voting and
insertion-confidence pruning at its inverse-WER weight of 0.12, the
`large-v3` + Parakeet + Vosk pool returns 9.79% WER — neutral versus
`large-v3` (the earlier unpruned prototype regressed to 20.05%), so gate G1
still fails because Vosk adds no useful diversity.

## ROVER pools

Fusion uses weighted deletion votes and prunes insertions that lack at least
half of the total candidate weight; without those rules the same rows produced
the earlier regressions (quality 10.15%, balanced 11.25%, low-latency 12.95%,
english-vosk 20.05%, all 31.78%).

| Pool | Best single | ROVER | Oracle | Gain | Clips | Overall G0 (≥0.5 pt gain) |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| quality: large-v3 + turbo + Parakeet | 9.79% | 9.29% | 8.00% | +0.50 pt | 500 | ✅ passes overall |
| balanced: medium + Parakeet + Apple | 11.55% | 9.88% | 8.50% | +1.67 pt | 500 | ✅ passes overall |
| low-latency: small + Parakeet + Apple | 14.77% | 11.83% | 9.06% | +2.94 pt | 500 | ✅ passes overall |
| english-vosk: large-v3 + Parakeet + Vosk | 9.79% | 9.79% | 8.68% | 0.00 pt | 500 | ❌ no gain (Vosk neutral) |
| all models | 9.79% | 9.37% | 7.27% | +0.42 pt | 500 | ❌ below target (still improves) |

Conclusion: deletion voting plus insertion-confidence pruning turns the
quality, balanced and low-latency pools into overall improvements over their
best single models; low-latency has the largest gain (+2.94 pt). Vosk is now
neutral rather than harmful but still adds no gain. A few small language slices
still regress versus the best single model in that slice, so per-slice review
remains required before claiming full G0. Raw pool results are in
`ensemble-simulation.json`.
