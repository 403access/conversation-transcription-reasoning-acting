# Ensemble simulation — 15 Dec 2026

Offline ROVER simulation over the stored 500-clip, 9-model transcripts from
`data/evals/asr.json`. No audio or models were loaded.

Command:

```bash
uv run --project services/core python services/core/scripts/eval_ensemble.py \
  --json reports/asr-accuracy/2026-12-15/ensemble-simulation.json
```

| Pool | Best single | ROVER | Oracle | Clips | Gate G0 (≥0.5 pt gain) |
| --- | ---: | ---: | ---: | ---: | --- |
| quality: large-v3 + turbo + Parakeet | 9.79% | 10.15% | 8.00% | 500 | ❌ fails (regression) |
| balanced: medium + Parakeet + Apple | 11.55% | 11.25% | 8.50% | 500 | ❌ marginal (+0.30 pt) |
| low-latency: small + Parakeet + Apple | 14.77% | 12.95% | 9.06% | 500 | ✅ passes (+1.82 pt) |
| all models | 9.79% | 30.69% | 7.27% | 500 | ❌ fails (weak .en models) |

Conclusion: the fusion pipeline improves the low-latency pool enough to be
useful, while quality-first Whisper ensembles do not beat single `large-v3`
with this weighted ROVER prototype. Only the low-latency pool should be
recommended as an opt-in ensemble default until the fusion algorithm improves.
The raw results are in `ensemble-simulation.json`.
