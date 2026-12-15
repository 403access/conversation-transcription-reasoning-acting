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

Vosk only beats `large-v3` on 1 of 500 clips (6 ties). Even at its inverse-WER
weight of 0.12, the `large-v3` + Parakeet + Vosk pool reaches 20.05% WER versus
9.79% for `large-v3` alone, so gate G1 fails for this model pack.

## ROVER pools

| Pool | Best single | ROVER | Oracle | Gain | Clips | Gate G0 (≥0.5 pt gain) |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| quality: large-v3 + turbo + Parakeet | 9.79% | 10.15% | 8.00% | −0.36 pt | 500 | ❌ fails (regression) |
| balanced: medium + Parakeet + Apple | 11.55% | 11.25% | 8.50% | +0.30 pt | 500 | ❌ marginal |
| low-latency: small + Parakeet + Apple | 14.77% | 12.95% | 9.06% | +1.82 pt | 500 | ✅ passes |
| english-vosk: large-v3 + Parakeet + Vosk | 9.79% | 20.05% | 8.68% | −10.26 pt | 500 | ❌ fails (Vosk insertions) |
| all models | 9.79% | 31.78% | 7.27% | −21.99 pt | 500 | ❌ fails (weak .en/Vosk models) |

Conclusion: the fusion pipeline improves the low-latency pool enough to be
useful, while quality-first Whisper ensembles and Vosk do not beat single
`large-v3` with this weighted ROVER prototype. Only the low-latency pool should
be recommended as an opt-in ensemble default until the fusion algorithm
improves. Raw pool results are in `ensemble-simulation.json`.
