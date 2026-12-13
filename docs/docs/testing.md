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
