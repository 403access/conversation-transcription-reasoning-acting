# Reports

Dated evidence for measurements that should not live only in a chat log or on
one laptop. Everything here is produced by a script in the repository and is
reproducible; numbers in a report describe one machine at one point in time.

| Report | Date | What it covers |
| --- | --- | --- |
| [`asr-accuracy/2026-12-13`](./asr-accuracy/2026-12-13/README.md) | 13 Dec 2026 | TRA-3 run over 7 film and 3 AMI meeting fixtures with 4 engines; rejected candidates; dashboard screenshot |

## Conventions

- One directory per topic, one directory per date: `reports/<topic>/<YYYY-MM-DD>/`.
- Each run ships `README.md` (method, table, caveats) plus the raw artefact —
  `results.json`, a screenshot, or both.
- Keep raw audio out of git; reference fixtures by id and source URL.
- If a report contradicts the docs, fix the docs and note the change in the
  report's README rather than editing history.

## Reproducing

```bash
make eval-asr          # writes data/evals/asr.json, read by the dashboard
```

Screenshots are captured against a running dashboard:

```bash
cd e2e && npx playwright screenshot --viewport-size "1440,1200" --full-page \
  --wait-for-timeout 3000 http://127.0.0.1:5173/accuracy \
  ../reports/asr-accuracy/2026-12-13/dashboard.png
```
