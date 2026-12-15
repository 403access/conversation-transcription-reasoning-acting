---
sidebar_position: 6
title: Testing
description: Unit, integration and end-to-end coverage, plus the fake microphone.
---

# Testing

## Layers

| Layer | Tool | Covers |
| --- | --- | --- |
| Unit | pytest | Segmenter, action parsing/execution, store, mock TTS WAV, voice parsing |
| Integration | pytest + TestClient | REST contract, WebSocket pipeline, speech events and fan-out |
| End-to-end | Playwright | Real browser, fake microphone, stubbed audio, English + German UI |
| Build | CI | Python lint, TypeScript typecheck, three production builds |

## Python tests

```bash
make test
# or
uv run --project services/core pytest -v
```

`services/core/tests`:

- `test_segmenter.py` — single utterance, short-blip rejection, forced cuts,
  two utterances in one stream, arbitrary chunk boundaries, flush.
- `test_actions.py` — note/task execution, rejected payloads, action block
  parsing and malformed block preservation.
- `test_api.py` — health, models, session lifecycle, export, 404s, no-op
  reasoning.
- `test_ws.py` — audio → transcript → reasoning → two executed actions, settings
  round-trip, capture-only reasoning-off, digest every-N cadence, automatic
  speech, manual speak + stop, the empty speak warning and speech fan-out.
- `test_tts.py` — mock WAV validity and duration scaling, macOS/eSpeak voice
  parsing, engine detection/fallback, `/api/models` TTS metadata and `/speak`
  validation.
- `test_profiles.py` — registry invariants, localization, language pinning and
  availability rules.
- `test_recordings.py` — raw PCM is written before ASR, WAV range playback,
  disabled recording, benchmark replay, persistence and WER.

Tests use
`Settings(data_dir=tmp_path, asr_engine="mock", llm_engine="mock", tts_engine="mock")`,
so no network calls, model downloads or OS voice processes occur.

## ASR accuracy fixtures

`make eval-asr` measures real engines against the committed speech catalog:
500 windows (156 minutes) recorded between 1935 and 2026, with one to five
speakers and twelve languages (`en`, `de`, `fr`, `es`, `it`, `nl`, `pl`, `pt`,
`ru`, `ja`, `ko`, `zh`). The references are human-written: uploader subtitles
for films, talks, lectures, interviews, audiobooks, podcasts, public meetings
and courtroom audio; AMI's manual word-level transcription for the meeting
clips; and the FLEURS, LibriSpeech and EdAcc transcriptions for the corpus
clips. The latest 243-clip expansion is German-only, making German the largest
language slice. Either way WER compares the model with text no speech model
produced.
The dashboard's **Accuracy** page shows the same stored result, filters the
catalog by decade, content, language and speaker count, and opens every clip's
metadata, audio and transcripts in a pushed-in detail sidebar. Every locally
installed ASR model is selected by default and marked with a dot, including
the native Apple Speech engine; models without stored scores appear as
"not scored" until a run covers them. A **Result breakdowns** panel charts
the stored run by language, speaker count, content kind, profile, decade or
clip length: WER and p95 bars, a model × parameter heatmap, a WER-versus-length
scatter and an accuracy-versus-latency bubble chart, plus catalog composition
bars for all 500 clips. The page has **Overview**, **Content** and **Analysis** tabs. Overview carries
the title, introduction and model list. Model rows have a benchmark checkbox,
installed status and stored scores; the first model is always selected and
opens a sidebar with its engine, licence-relevant status, metrics and
per-profile/per-language WER, plus a scrollable per-clip list with each video's
WER and p95 latency. Running from the list shows clip progress, per-row counts,
live clip results and queued/running/done badges. An external benchmark
writing `data/evals/asr-status.json` publishes the same clip progress, partial
rows and finished models; the selected sidebar follows both running and
finished models, refreshing stored results as models complete. Content is the filterable 500-clip catalog; Analysis holds the
breakdown charts and live run log, with the charts on the left and the run log
in a sticky right rail. Below 1180 px the rail moves above the charts. WER, p95 and RTF are explained
by tooltips on the table headers and chart axes, plus a collapsible glossary
under the model comparison.

The bulk corpora keep the repository small: their manifest entries and
references are committed, but the WAVs live under
`services/core/fixtures/asr/media/` (gitignored) and are fetched on demand.
Run `make fixtures-all` once before evaluating or playing them; without audio
the page shows an offline marker on the card and the evaluation explains which
command to run.

```bash
make fixtures-all                   # fetch the on-demand WAVs once
make eval-asr                       # base + small, per-fixture rows
uv run --project services/core python \
  services/core/scripts/eval_asr.py --models base small large-v3-turbo \
  parakeet-tdt-0.6b-v3 --detail --json out.json
```

The catalog deliberately spans very different media:

| Content | Clips | Examples |
| --- | --- | --- |
| Film scenes | 10 | 1930s–1960s public-domain features, optical soundtracks, music beds |
| Talks | 12 | TED/TEDx in English, French, Spanish, Italian and German |
| Lectures | 4 | Feynman, Lewin, Yale open courseware, a 2024 Edinburgh lecture |
| Interviews | 4 | Gorbachev, a-ha in 1990, Irish farmers, Margot Robbie |
| Public speeches | 4 | JFK (1961, 1962), Martin Luther King (1963), Queen Elizabeth (2019) |
| Meetings | 33 | 29 AMI headset windows across ten meetings, plus the 2021 video call and earlier AMI clips |
| Audiobooks | 209 | 56 LibriSpeech chapters, 150 German MLS windows, plus the original narrations |
| Read speech | 176 | FLEURS studio readers in eleven locales; 93 German train sentences |
| Phone calls | 40 | EdAcc dyadic conversations, 2023, wide accent coverage |
| Other | 8 | Podcast, panel, courtroom, sports commentary, street, ASMR, tutorial, mission radio |

Every manifest entry carries a `content` block: kind, recording year, speaker
count, accent, microphone, environment, music flag, overlap, speech-to-floor
ratio, topic and caption language. The page renders those fields on the cards
and in the detail sidebar, alongside the source, licence, reference transcript
and per-model scores. Profiles follow content and the measured speech-to-floor
ratio, not the model score.

Measured on the original ten-clip set on an M3 MacBook Air (16 kHz mono,
production segmenter, `beam_size=1`, models loaded once and warmed before
timing):

| Model | Engine | WER | p95 utterance | RTF |
| --- | --- | --- | --- | --- |
| `base` | faster-whisper | 26.6% | 2.0 s | 7.2× |
| `small` | faster-whisper | 20.1% | 8.0 s | 2.2× |
| `large-v3-turbo` | faster-whisper | 15.7% | 16.5 s | 0.7× |
| `parakeet-tdt-0.6b-v3` | sherpa-onnx | 17.6% | 0.9 s | 15.6× |

p95 is pooled over every utterance in those ten clips, not the maximum of each
clip's p95. A stored run only scores the clips it covered; run the evaluation
again to score the whole catalog.

The full run, per-clip table and rejected candidates are archived in
`reports/asr-accuracy/2026-12-13/` together with a dashboard screenshot.

Ensemble tests live in `services/core/tests/test_ensemble.py` (weighted ROVER
fusion, parallel candidate execution, timeout/failure isolation, runtime pool
leases and ensemble settings), `services/core/tests/test_vosk.py` (optional Vosk
adapter against a fake module), `services/core/tests/test_cohere.py` (optional
Cohere ONNX adapter against a fake sherpa module) and
`services/core/tests/test_eval_api.py` (offline ensemble comparison endpoint). `scripts/eval_ensemble.py` replays
stored transcripts through the same fusion function without loading models;
`GET/POST /api/eval/asr/ensemble` powers the Accuracy page's Ensemble tab. The
15 Dec 2026 report is under `reports/asr-accuracy/2026-12-15/`, including the
real 500-clip Vosk benchmark (`vosk-results.json`; Vosk small English measured
81.8% WER overall / 33.5% on English clips, so gate G1 fails), the real
German Cohere benchmark (`cohere-german-results.json`, 7.71% German WER
standalone) and fusion regression tests for insertion pruning, deletion voting
and word-token/punctuation handling. The improved fusion reports 9.21% quality,
9.99% balanced, 11.61% low-latency and 9.17% all-model ROVER WER (500 clips);
the Apple Speech-primary `german-realtime` pool reaches **4.94% German WER**
on 253 German fixtures (best single 7.00%), meeting the ≤5% target while all
members have RTF > 1. The accuracy-first German pool reaches 4.82%. Reproduce
the German Cohere run with
`eval_asr.py --models cohere-transcribe-14-lang --language de --no-save`.

The original 57 fixtures are committed as 16 kHz mono WAVs and `.txt`
references, so they run offline out of the box. The 200 bulk entries commit
only the manifest and references; their audio is fetched on demand into the
ignored `media/` directory. `make fixtures-all` runs every fetcher:
`fixtures-asr` (YouTube/archive uploads), `fixtures-ami`, `fixtures-fleurs`
and `fixtures-bulk` (LibriSpeech, Multilingual LibriSpeech, EdAcc and
VoxPopuli). `make fixtures-asr` downloads only the pinned window plus padding
with `yt-dlp`/ffmpeg, slices it with PyAV, and writes the upload poster as the
card image. Previously cached full sources are still reused. `fixtures-ami`
re-downloads AMI meeting audio and manual annotations and rebuilds the
reference from the word timings. `fixtures-fleurs` streams the FLEURS dev
archives, keeps only the pinned WAVs and rebuilds the reference from the TSV
transcriptions. `fixtures-bulk` pages rows through the Hugging Face dataset
viewer or reads VoxPopuli's remote Parquet shards with DuckDB.

Two details keep the numbers honest:

- **Reference provenance.** Captions on YouTube are not always verbatim: AI
  re-dubs replace the audio with paraphrased speech, and some uploads ship
  translated subtitle packs. The original film set was screened with `small`
  before it was added; a WER much higher than ~20% means the text is not what
  the speakers say, and the window is dropped or the upload replaced. Treat new
  catalog entries as curated candidates until they have passed the same screen.
- **Level.** Film mixes arrive far quieter than a close microphone, so speech
  frames sit just above the energy VAD threshold and music fills count as
  speech. The fetch step normalises each window to a microphone-like speech
  level; the threshold itself stays at the production default.


Film dialogue is dense, so the segmenter closes utterances later than it would
on a live conversation. The AMI references keep disfluencies (`um`, `uh`) and
speaker overlap; Whisper often drops the fillers, so its WER on the meeting
clips is not directly comparable to a cleaned subtitle track. Treat absolute WER
as corpus-specific and compare models with each other.

### Screening new fixtures

The scripts below cover the workflow that produced the set:

```bash
# 0. plan the densest cue-aligned window for an existing manifest entry
uv run --project services/core --with yt-dlp python \
  services/core/scripts/fetch_asr_fixtures.py --plan --only clean-interrogation \
  --target clean-interrogation=45

# 1. find long uploads with manual (not auto-generated) English captions
uv run --project services/core --with yt-dlp python \
  services/core/scripts/discover_asr_fixtures.py --query "Beat the Devil 1953 full movie"

# 2. rank the dialogue-dense windows in a subtitle track
uv run --project services/core --with yt-dlp python \
  services/core/scripts/find_fixture_windows.py --url https://www.youtube.com/watch?v=HPNwWfPiGKQ

# 3. confirm the captions match the audio; exits 1 above --max-wer
uv run --project services/core --with yt-dlp --with av python \
  services/core/scripts/screen_asr_fixture.py \
  --url https://www.youtube.com/watch?v=HPNwWfPiGKQ --start 5282.1 --end 5326.7
```

AMI windows skip caption screening because the corpus ships manual word
annotations. Add a manifest entry with `source.corpus: "ami"`,
`source.meeting: "ES2002a"`, `source.channel` (`Mix-Headset` for the close mix,
an `Array1-*` channel for the far-field room) and the window in `start`/`end`,
then run `make fixtures-ami`; the reference is rebuilt from the annotations.

## End-to-end tests

```bash
make test-e2e
```

What happens:

1. `e2e/scripts/make_fixture.py` regenerates a WAV with alternating
   speech-like energy and silence.
2. Playwright starts a dedicated core on `:8790` with mock engines and fast debounce.
3. Playwright builds the dashboard and starts `vite preview` on `:4175`.
4. Chromium launches with:

   ```
   --use-fake-ui-for-media-stream
   --use-fake-device-for-media-stream
   --use-file-for-fake-audio-capture=e2e/fixtures/speech-loop.wav
   ```

5. The spec clicks **New session**, **Start listening**, and waits for
   transcript, reasoning, action and artifact test ids.
6. A second spec verifies settings persistence through the REST API.
7. A German spec switches the UI to German, uses `asr_language: de`, and asserts
   German mock transcription, reasoning and action payloads.
8. `voice.spec.ts` stubs `HTMLMediaElement.play()` and covers automatic
   narration, manual replay, stop/mute, German language matching, voice settings
   persistence and speech fan-out to a second viewer tab.
9. `time-range.spec.ts` drives the session range sliders from the keyboard,
   checks the filtered transcript badge and empty state, then resets the range.
10. Profile specs cover the gallery, API availability, an offline-demo session
    and capture-only sessions with reasoning disabled.
11. `transcript-words.spec.ts` clicks a transcript word, asserts the matching
    `/audio/clip` request, and verifies keyboard activation and the playing
    state.

The fake device loops the WAV, so the segmenter produces a new utterance every
few seconds without a human in the loop. The e2e core is started with
`CTRA_TTS_ENGINE=mock`, so voice tests never depend on macOS voices or an audio
device.

### Visual captures

With a core and dashboard already running, and at least one session containing
utterances, capture the time-range states:

```bash
npm run capture:time-range --workspace @ctra/e2e -- \
  --url http://127.0.0.1:4180
```

The script resolves the newest session with audio (or `--session <id>`),
drags both borders, and writes full, trimmed and mobile screenshots to
`e2e/test-results/time-range/`.

## CI

`.github/workflows/ci.yml` runs three jobs:

- **python** — `uv sync`, ruff, pytest.
- **web** — `npm ci`, dashboard typecheck/build, docs build, site build.
- **e2e** — Playwright with Chromium, artifacts uploaded on failure.

`.github/workflows/pages.yml` builds the Astro site and Docusaurus docs from the
same commit and deploys them together to GitHub Pages.

## Writing new tests

- Prefer the mock engines; assert on events and persisted state rather than
  wall-clock timing.
- For pipeline changes, extend `test_ws.py` instead of adding sleep-based tests.
- For UI changes, select by role or `data-testid`; do not couple to CSS classes.
- Keep e2e under two minutes locally. If a test needs real models, mark it
  separately and opt in through an environment variable.

## Manual QA checklist

- [ ] Mic permission denied shows an actionable error.
- [ ] Stopping the core reconnects the dashboard automatically.
- [ ] Settings survive a page reload.
- [ ] Export contains transcript, reasoning, actions and artifacts.
- [ ] Mock banner appears only when an engine is actually mocked.
- [ ] Voice on speaks the next reply; Voice off and Stop silence it.
- [ ] Replaying an older reasoning entry still produces audio after a reload.
- [ ] Clicking a transcript word plays only that word's slice of the recording,
      including on utterances recorded before word timings existed.
- [ ] A German session uses a German voice when one is installed.
- [ ] A second viewer tab hears the same reply without owning a microphone.
- [ ] Both range borders drag, the window shifts, keyboard arrows nudge, and the
      transcript follows the selection.
- [ ] Layout holds at 360 px, 768 px and 1440 px widths.
