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

`make eval-asr` measures real engines against ten 45-second clips: seven
scenes from public-domain films and three windows from the AMI Meeting Corpus.
The film reference is the uploader's human-written subtitle track; the AMI
reference is the corpus's manual word-level transcription. Either way WER
compares the model with text no speech model produced. The dashboard's
**Accuracy** page shows the same stored result and can start a run from the
browser.

```bash
make eval-asr                       # base + small, per-fixture rows
uv run --project services/core python \
  services/core/scripts/eval_asr.py --models base small large-v3-turbo \
  parakeet-tdt-0.6b-v3 --detail --json out.json
```

| Fixture | Profile | Source | Why it is here |
| --- | --- | --- | --- |
| `clean-interrogation` | clean | Kansas City Confidential (1952) | Three speakers in a quiet room, highest speech-to-floor ratio (39 dB) |
| `accented-kindler` | accented | The Stranger (1946) | Orson Welles speaks German-accented English |
| `accented-scottish` | accented | The 39 Steps (1935) | Scottish and English regional accents, no music |
| `accented-ensemble` | accented | Beat the Devil (1953) | Italian, Hungarian and British accents over each other |
| `noisy-detour` | noisy | Detour (1945) | Poverty-row optical soundtrack, hiss on every line (15 dB) |
| `noisy-train` | noisy | The Lady Vanishes (1938) | Carriage rumble under overlapping voices (17 dB) |
| `noisy-score` | noisy | D.O.A. (1950) | Fast dialogue over a continuous jazz score |
| `modern-meeting-intro` | clean | AMI ES2002a (2005) | Contemporary three-speaker meeting kick-off, headset mix |
| `modern-meeting-chat` | accented | AMI ES2002a (2005) | British English small talk, headset mix with little overlap |
| `modern-meeting-room` | noisy | AMI ES2002a (2005) | Same meeting through a table array: distance, reverb and four overlapping voices |

Profiles follow content and the measured speech-to-floor ratio, not the model
score. Measured on an M3 MacBook Air (16 kHz mono, production segmenter,
`beam_size=1`, models loaded once and warmed before timing):

| Model | Engine | WER | p95 utterance | RTF |
| --- | --- | --- | --- | --- |
| `base` | faster-whisper | 26.6% | 2.0 s | 7.2× |
| `small` | faster-whisper | 20.1% | 8.0 s | 2.2× |
| `large-v3-turbo` | faster-whisper | 15.7% | 16.5 s | 0.7× |
| `parakeet-tdt-0.6b-v3` | sherpa-onnx | 17.6% | 0.9 s | 15.6× |

p95 is pooled over every utterance in the ten clips, not the maximum of each
clip's p95.

The full run, per-clip table and rejected candidates are archived in
`reports/asr-accuracy/2026-12-13/` together with a dashboard screenshot.

The fixtures are committed as 16 kHz mono WAVs and `.txt` references, so the
harness and the page run offline. Film fixtures also carry 480 px scene stills.
`make fixtures-asr` re-downloads the film sources with `yt-dlp`, slices the
windows with PyAV, extracts the still with ffmpeg and rewrites the references
from the subtitle files. `make fixtures-ami` re-downloads AMI meeting audio and
manual annotations with the standard library and rebuilds the reference from the
word timings.

Two details keep the numbers honest:

- **Screening.** Captions on YouTube are not always verbatim: AI re-dubs replace
  the audio with paraphrased speech, and some uploads ship translated subtitle
  packs. Every candidate is transcribed with `small` before it is added; a WER
  much higher than ~20% means the text is not what the actors say, and the
  window is dropped or the upload replaced.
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

Three scripts cover the workflow that produced the set:

```bash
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
