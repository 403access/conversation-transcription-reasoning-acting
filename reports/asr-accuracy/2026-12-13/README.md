# ASR accuracy report — 13 Dec 2026

Full run of the TRA-3 harness over the committed film and meeting fixtures,
plus the dashboard view that ships the numbers.

> The dashboard catalog has since grown to 49 clips across 1935–2026, five
> languages and 15 content types. The run below covers the original ten-clip
> film + AMI set and remains the reference measurement for those clips.

![Accuracy page in the dashboard](./dashboard.png)

- Machine: Apple M3 MacBook Air, 24 GB, macOS 27.2.1 (`arm64`)
- Engines: `faster-whisper` 1.2.1 (CPU int8) and `sherpa-onnx` Parakeet TDT v3
- Decoding: `beam_size=1`, `vad_filter=False`, `condition_on_previous_text=False`
- Segmenter: production defaults (`threshold=0.012`, `silence_ms=650`,
  `max_utterance_ms=15000`)
- Timing: each model is loaded once and warmed before the run, so p95 is decode
  latency over every utterance, not model load.
- Raw data: [`results.json`](./results.json) — every row, transcript, reference
  and utterance latency included

## Command

```bash
uv run --project services/core python services/core/scripts/eval_asr.py \
  --models base small large-v3-turbo parakeet-tdt-0.6b-v3 --detail
```

The run also writes `data/evals/asr.json`, which is what the dashboard's
**Accuracy** page reads.

## Totals

| Model | Engine | WER | p95 utterance | RTF | Clips |
| --- | --- | --- | --- | --- | --- |
| `base` | faster-whisper | 26.6% | 2.0 s | 7.2× | 10 |
| `small` | faster-whisper | 20.1% | 8.0 s | 2.2× | 10 |
| `large-v3-turbo` | faster-whisper | 15.7% | 16.5 s | 0.7× | 10 |
| `parakeet-tdt-0.6b-v3` | sherpa-onnx | 17.6% | 0.9 s | 15.6× | 10 |

RTF is speech seconds per wall-clock second, so higher is faster. Parakeet is
the interesting row: it nearly matches turbo's WER while transcribing roughly
20× faster on this CPU. Turbo still has the lowest WER, but it is slower than
real time here.

## Fixtures

Seven clips are scenes from US public-domain films; three are windows from the
AMI Meeting Corpus (`ES2002a`, CC BY 4.0) with the corpus's manual word-level
transcription:

- `modern-meeting-intro` — three speakers, quiet headset mix.
- `modern-meeting-chat` — two British English speakers, little overlap.
- `modern-meeting-room` — the same meeting through a table array microphone:
  distance, reverberation and four overlapping voices.

AMI references keep disfluencies (`um`, `uh`) and overlap, so absolute WER on
the meeting clips is not directly comparable to cleaned film subtitles.

## Per clip

| Fixture | Profile | base | small | turbo | parakeet |
| --- | --- | --- | --- | --- | --- |
| Kansas City Confidential (1952) | clean | 14.5% | 10.2% | 9.1% | 15.0% |
| The Stranger (1946) | accented | 32.6% | 30.2% | 22.7% | 32.0% |
| The 39 Steps (1935) | accented | 28.2% | 11.7% | 10.2% | 8.2% |
| Beat the Devil (1953) | accented | 30.9% | 20.9% | 11.5% | 22.0% |
| Detour (1945) | noisy | 18.9% | 17.5% | 8.8% | 8.3% |
| The Lady Vanishes (1938) | noisy | 17.0% | 11.2% | 12.6% | 10.2% |
| D.O.A. (1950) | noisy | 34.3% | 25.9% | 17.9% | 24.9% |
| AMI ES2002a intro (2005) | clean | 30.8% | 23.1% | 25.6% | 15.4% |
| AMI ES2002a chat (2005) | accented | 27.9% | 24.5% | 21.1% | 26.5% |
| AMI ES2002a room (2005) | noisy | 37.4% | 35.1% | 29.0% | 19.1% |

## Candidates that were rejected

Screening mattered more than expected. The same script that accepts a film
fixture (`services/core/scripts/screen_asr_fixture.py`) rejected these uploads
because the subtitle text is not what the actors say:

| Upload | Symptom | WER |
| --- | --- | --- |
| Kansas City Confidential `WGyEelzJaMs` | AI re-dub: audio paraphrases the captions ("florist" vs "flower shop") | 79% |
| Charade `VhGNhwOtbVs` | AI re-dub, same pattern | 75% |
| Scarlet Street `MNRSxu22NxU` | English track is a translation of an Italian subtitle pack ("a grave for me to flower it") | 77% |
| The Hitch-Hiker `GtVOet_2_Y8` | audio download refused (HTTP 403) on every format | — |

The same scene from the `oSgrXAes_MI` upload of Kansas City Confidential, which
ships a verbatim track, scores 14.5–9.1% on the same models.

AMI windows need no caption screening because the corpus ships manual word
annotations; `make fixtures-ami` rebuilds their references from the timings.

## Reading the numbers

- Film mixes are dense; the energy VAD closes utterances later than it would on
  a live conversation, so absolute WER is film-specific. Compare models with
  each other.
- `accented-kindler` and `noisy-score` are the hard rows for every Whisper
  engine; the German-accented scene and the continuous jazz score separate model
  quality much more than the clean interrogation.
- Parakeet on `accented-scottish` (8.2%), `noisy-detour` (8.3%) and the AMI
  far-field room (19.1%) beats every Whisper model. The room clip is the clearest
  win: Whisper degrades much more under distance and reverberation.
- Turbo wins the overall WER but takes 16.5 s at p95 on this CPU, slower than
  the audio itself. Parakeet is the practical real-time choice on the same
  machine.
