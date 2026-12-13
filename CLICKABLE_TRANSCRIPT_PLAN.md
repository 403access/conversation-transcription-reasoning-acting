# Plan: Clickable transcript words with audio playback

## Goal

Every word in the live transcript becomes an interactive element. Clicking it plays the matching slice of the current session recording. This works while a session is still recording and afterwards, with keyboard access and a visible playing state.

## Key decisions

1. **Playback source:** the session recording (`data/recordings/<session>.pcm`) served as WAV, not browser speech synthesis.
2. **Playback mechanism:** a new backend clip endpoint that returns just the requested time slice as WAV. This avoids seek and duration problems while the recording is still growing, which the existing full-file WAV endpoint cannot reliably solve.
3. **Word timings:** use real ASR word timestamps where available (`faster-whisper`), and fall back to proportional timings by word length for mock, Sherpa, and legacy rows. The UI always has a timing for every word.
4. **No new dependency:** use an `Audio` element with blob URLs and abort/replace on each click.

---

## 1. Backend: word timings on utterances

### `services/core/src/ctra/asr/base.py`

- Add a `WordTiming` dataclass: `text`, `start_ms`, `end_ms` relative to the utterance segment.
- Add `words: tuple[WordTiming, ...] = ()` to `Transcript`.

### `services/core/src/ctra/asr/faster_whisper.py`

- Call `model.transcribe(..., word_timestamps=True)`.
- Collect word tokens with their `start` and `end` seconds, convert to milliseconds, and return them in `Transcript.words`.
- Keep the existing utterance text construction unchanged.

### `services/core/src/ctra/asr/sherpa.py`

- Best effort: read token timestamps from the stream result if the installed `sherpa-onnx` version exposes usable timestamps.
- Otherwise return no words and rely on the proportional fallback. Do not add a fragile subword-to-word mapping.

### `services/core/src/ctra/asr/mock.py`

- No changes. Mock ASR has no real timings, so runtime estimates them deterministically.

### `services/core/src/ctra/runtime.py`

- Add a helper that turns `(text, segment.start_ms, segment.end_ms, result.words)` into absolute word timings:
  - Use engine word timings when they align with the whitespace-tokenized utterance text after normalizing punctuation and case.
  - Otherwise split on whitespace and distribute `segment_end_ms - segment_start_ms` across words weighted by `len(word) + 1`.
  - Clamp all values inside the utterance span and keep them monotonic.
- Pass the resulting list to `store.add_utterance(...)`.

### `services/core/src/ctra/store.py`

- Add a nullable `words TEXT` column to the `utterances` schema.
- Migrate existing databases with `ALTER TABLE ... ADD COLUMN words TEXT`.
- Accept `words` in `add_utterance` and JSON-serialize it.
- Decode `words` when listing utterances so snapshots and REST responses expose a typed array.
- Add round-trip and migration tests.

### API shape

`Utterance` gains:

```ts
words?: { text: string; start_ms: number; end_ms: number }[] | null
```

Timestamps are absolute session-recording milliseconds, matching `start_ms` and `end_ms`.

---

## 2. Backend: per-word audio clip endpoint

### `services/core/src/ctra/recordings.py`

- Add helpers to convert milliseconds to PCM byte offsets and read a clamped PCM range.
- Reuse the existing `wav_header`.
- Add unit tests for clamping, odd offsets, empty ranges, and header correctness.

### `services/core/src/ctra/api.py`

Add:

```text
GET /api/sessions/{session_id}/audio/clip?start_ms=<int>&end_ms=<int>
```

Behavior:

- `200 audio/wav` with a valid WAV header around the requested PCM slice.
- `Cache-Control: no-store`.
- Clamp to the currently recorded duration so live playback works while the recording grows.
- `400` for invalid or empty ranges, or clips beyond a reasonable cap (for example 15 seconds).
- `404` when the session has no recording.
- No full-file load; read only the requested segment.

---

## 3. Frontend: clickable words and playback

### `apps/dashboard/src/lib/protocol.ts`

- Add `WordTiming` and `words` to `Utterance`.

### `apps/dashboard/src/lib/api.ts`

- Add `audioClipUrl(sessionId, startMs, endMs)`.
- Add a binary-safe `fetchAudioClip` helper. It must not use the JSON `request()` helper.

### New `apps/dashboard/src/lib/useWordPlayback.ts`

A small hook/controller that:

- Fetches the word clip with `AbortController`.
- Plays it through one reusable `Audio` element.
- Revokes previous blob URLs and stops prior playback on a new click.
- Tracks `playing: { utteranceId, index } | null` and an optional playback error.
- Cleans up on unmount and when `sessionId` changes.

### `apps/dashboard/src/components/TranscriptPanel.tsx`

- Render the utterance text as word-sized `<button>` elements inside the existing `<p>`.
- Use `utterance.words` when present; otherwise estimate timings client-side from `start_ms` and `end_ms` so older sessions remain clickable.
- Add `onPlayWord(utterance, index)` and `playingWord` props.
- Mark the active word with `is-playing` and `aria-pressed`.
- Add per-word `aria-label`: `Play <word> at <time>`.
- Keep existing speaker, metadata, empty states, and time-range filtering untouched.
- Clicking a word must not select the surrounding transcript or trigger line-level actions.

### `apps/dashboard/src/pages/SessionPage.tsx`

- Instantiate the playback hook.
- Pass `onPlayWord`, `playingWord`, and any playback error into `TranscriptPanel`.
- Optionally allow clicking the line timestamp to play the full utterance. Keep this small and additive.

### Styling and i18n

- `apps/dashboard/src/styles/components/transcript.css`
  - Hover and focus treatment for `.transcript-word`.
  - Highlight for `.transcript-word.is-playing`.
  - Preserve natural wrapping and punctuation spacing.
- `apps/dashboard/src/lib/i18n.tsx`
  - Add English and German strings for "play word", "playing", and "audio unavailable".
- Keep buttons keyboard-focusable with a visible focus ring.

### Audio-unavailable behavior

- If the session has no recording, words remain rendered but show a clear title or status explaining that no audio was recorded. Do not fail silently.
- If a clip request fails mid-session, stop the playing state and show a short non-blocking error.

---

## 4. Tests

### Python

- `tests/test_word_timings.py`
  - Proportional fallback fills exactly the utterance span.
  - Timings are monotonic and non-overlapping within the utterance.
  - Engine timings are used when aligned.
  - Misaligned or missing engine timings fall back safely.
  - Empty and punctuation-only text is handled.
- `tests/test_recordings.py`
  - Millisecond-to-byte conversion and clamping.
  - Clip PCM matches the source bytes.
  - WAV header length and data size are correct.
- `tests/test_api.py`
  - Clip endpoint returns `RIFF` bytes and the expected duration.
  - `404` without a recording; `400` for invalid ranges.
- `tests/test_store.py`
  - Words round-trip through SQLite.
  - Old tables migrate without data loss.
- `tests/test_ws.py`
  - `utterance.final` contains non-empty word timings bounded by the utterance.

### Frontend and E2E

- `npm run typecheck`.
- Extend the recording or pipeline E2E flow:
  - Wait for transcript words.
  - Click a word.
  - Assert `/audio/clip?start_ms=...&end_ms=...` is requested.
  - Assert the word gains the playing state and playback completes.
- Confirm keyboard activation works via Enter and Space.

---

## 5. Edge cases handled

- Recording still in progress and file growing.
- Session recording disabled (`CTRA_RECORD_AUDIO=false`).
- Legacy utterances without stored word timings.
- Mock ASR and Sherpa without reliable word timestamps.
- Punctuation attached to words.
- Rapid repeated clicks: previous fetch and audio are cancelled.
- Range-filtered transcript: only visible utterances are rendered, playback uses absolute timings.
- Session switch: playback stops and stale requests are aborted.
- Very large word indices or malformed timings: backend clamps, frontend guards.

## 6. Verification

```bash
uv run --project services/core pytest
uv run --project services/core ruff check services/core/src services/core/tests
npm run typecheck
npm run test:e2e
```

## Out of scope

- Waveform visualization or a seek bar inside the transcript.
- Real word-level timestamps for Sherpa if its Python binding exposes none.
- Rewriting benchmark segments to include word timings.
- Cloud TTS/STT integration.
