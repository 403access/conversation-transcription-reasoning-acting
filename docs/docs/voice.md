---
sidebar_position: 8
title: Local voice output
description: Local text-to-speech engines, spoken reasoning replies, UI controls and the scenarios covered by tests.
---

# Local voice output

CTRA can speak the reasoning reply back to the room. Voice output is the last
stage of the same local loop:

```mermaid
flowchart LR
  MIC[Microphone] --> ASR[Whisper]
  ASR --> LLM[Ollama]
  LLM --> ACT[Actions]
  LLM --> TTS[Local TTS]
  TTS -->|speech.final · base64 WAV| UI[Dashboard audio]
```

The reply text is synthesized on the same machine that ran the model. Nothing
is sent to a cloud voice service, and the audio buffer is not written to disk:
the WAV lives in a temporary directory only until it is fanned out over the
session socket.

## Engines

| Engine | Platform | How it works | Notes |
| --- | --- | --- | --- |
| `say` | macOS | Apple system voices write a 22 kHz WAV | Preferred automatically on macOS; 100+ installed voices |
| `piper` | Any (optional) | External `piper` binary writes a WAV from `.onnx` + `.onnx.json` voice models | Neural German/English voices; GPL engine boundary kept out-of-process; opt-in `make models-piper` |
| `espeak` | Linux / BSD | `espeak-ng` or `espeak` writes a WAV | Install with `sudo apt install espeak-ng` |
| `mock` | Any | Deterministic one-tone-per-word WAV | Used by tests, CI and machines without a voice binary |

`CTRA_TTS_ENGINE=auto` (the default) probes in this order:

1. macOS `say`, if present.
2. `piper`, when the binary and at least one installed voice model exist.
3. `espeak-ng`, then `espeak`, if present.
4. The deterministic mock.

Forcing `say`, `piper` or `espeak` does not crash when unavailable: CTRA
degrades to the mock, emits `tts.status` with `degraded: true`, and explains the
reason in `/api/health` and the dashboard.

### Optional Piper neural voice

Install the `piper` binary separately (`pip install piper-tts` or `piper1-gpl`
depending on your platform) and download a voice model:

```bash
make models-piper                         # de_DE-thorsten-high into <data>/models/piper
make models-piper PIPER_VOICE=en_US-lessac-medium
export CTRA_TTS_ENGINE=piper
```

Piper voices carry their own dataset/model licences; check the voice card before
redistributing. Set `CTRA_TTS_PIPER_BIN` or `CTRA_TTS_PIPER_MODEL_DIR` to
override auto-detection, and use `CTRA_TTS_VOICE=de_DE-thorsten-high` to pick a
specific voice.

## Quick start

```bash
make dev
```

Open a session and press **Voice on** in the session header. The next reasoning
reply is spoken automatically. To make every new session start with voice on:

```bash
export CTRA_TTS_AUTO_SPEAK=true
make dev
```

The dashboard exposes the same controls:

- **Voice on / Voice off** in the session header toggles automatic narration and
  stops any reply that is currently speaking.
- The speaker icon on each reasoning entry replays that reply on demand.
- **Stop speaking** silences the active reply without changing the automatic
  setting.
- **Settings → Voice** selects a specific OS voice and shows the active engine.
  The runtime page lists the installed voices and the TTS environment variables.

## Scenarios

### 1. Automatic narration

**Trigger:** `speak_replies` is on and a reasoning pass finishes.
**Behaviour:** the runtime broadcasts `speech.start`, then synthesizes the
reply sentence by sentence (target `CTRA_TTS_CHUNK_CHARS`). Every chunk except
the last is sent as `speech.chunk`; the last carries the aggregate metrics in
`speech.final`. Connected clients queue the chunks and start playing the first
one immediately, instead of waiting for the whole reply.
**You see:** a pulsing **speaking** indicator on the Reasoning panel while the
reply is being prepared or played.
**Covered by:** `test_auto_speech_speaks_reasoning_as_local_wav` (pytest) and
`auto voice reads the reasoning reply with a local WAV` (Playwright).

### 2. Manual replay

**Trigger:** the user presses the speaker icon on a finished reasoning entry.
**Behaviour:** the dashboard sends `control.speak` with the reasoning id and its
text. The runtime uses the text directly, so a replay still works after a
reload or when the entry is older than the context window.
**You see:** the same speaking indicator, scoped to that entry.
**Covered by:** `manual replay speaks a finished reasoning entry` (Playwright).

### 3. Stop, mute and replace

**Trigger:** **Stop speaking**, **Voice off**, or a newer reply while one is
still being synthesized.
**Behaviour:** the runtime increments a generation counter, cancels the pending
task, and broadcasts `speech.stopped`. Results that belong to an older
generation are discarded, so stale audio never starts playing.
**You see:** the indicator disappears immediately. Turning voice off also
persists `speak_replies: false` on the session.
**Covered by:** `stop speaking and the voice toggle are independent and
persistent` (Playwright).

### 4. Language matching

**Trigger:** a German session, or a session with `asr_language: "de"`.
**Behaviour:** the runtime resolves the reply language exactly like reasoning
does: explicit session language first, then the language of the latest
utterance. On macOS a matching `de_DE` voice is chosen automatically.
**You see:** German reasoning text is spoken, and the indicator exposes
`data-language="de"`.
**Covered by:** `German sessions get German voice output` (Playwright) and
`test_german_session_answers_in_german` (pytest, reasoning side).

### 5. Explicit voice selection

**Trigger:** the user picks a voice in **Settings**.
**Behaviour:** the voice name is stored per session and used for every reply
until changed. An empty value means “use the system default”, which still
follows the language when possible.
**You see:** the choice survives a reload; `GET /api/sessions/{id}` returns it
in `session.settings.tts_voice`.
**Covered by:** `voice settings round-trip through the settings panel`
(Playwright).

### 6. Viewer-only tabs and multi-client fan-out

**Trigger:** a second tab opens the same session while voice is enabled.
**Behaviour:** speech events are broadcast like every other event. The viewer,
which owns no microphone, still receives the final WAV and plays it.
**You see:** both tabs show the same speaking indicator and spoken text.
**Covered by:** `speech events fan out to a second viewer tab` (Playwright) and
`test_speech_is_fanned_out_to_every_client` (pytest).

### 7. Mock voice in tests and CI

**Trigger:** `CTRA_TTS_ENGINE=mock`.
**Behaviour:** the mock renders one short, quiet tone per word. Its duration
scales with the text, which lets tests assert that long replies produce longer
audio. It is intentionally not speech.
**You see:** a `TTS mock` engine badge and the mock-engines banner.
**Covered by:** the pytest suite runs with `tts_engine="mock"`; the Playwright
configuration forces the same engine.

### 8. Missing engine and runtime failure

**Trigger:** `say`/`espeak` is requested but not installed, or a real engine
fails while synthesizing.
**Behaviour:** at boot the engine is replaced with the mock and a note is added
to `/api/health`. At runtime the session swaps to the mock, emits `tts.status`
with `degraded: true`, then retries once. If the retry also fails, the client
receives `speech.failed` and the pipeline keeps running.
**You see:** an engine note and a pipeline notice; transcription, reasoning and
actions are unaffected.
**Covered by:** `test_detect_engines_prefers_an_available_local_voice` and the
degradation path in the runtime unit tests.

### 9. Browser autoplay and a silent machine

**Trigger:** the first reply is ready before the user has interacted with the
page, or the machine has no audio output.
**Behaviour:** the server still synthesizes and broadcasts. The browser’s
`HTMLAudioElement.play()` promise may reject; the dashboard turns that into a
pipeline notice instead of losing the transcript or reasoning.
**You see:** an actionable error banner; pressing **Voice on** (a user gesture)
enables playback again.
**Covered by:** the UI handles `speech.failed` and playback rejection; this is a
manual QA item because headless Chromium has no audio device.

### 10. Long replies

**Trigger:** the reasoning text is longer than `CTRA_TTS_MAX_CHARS` (default
600).
**Behaviour:** the runtime normalises whitespace, truncates the text, and only
then synthesizes. The full reasoning text stays in the transcript and export.
**You see:** audio for the truncated prefix; the reasoning panel still contains
the complete reply.
**Covered by:** `test_mock_speech_echoes_requested_voice_and_stays_bounded`.

### 11. Action receipts

Notes and tasks are executed after reasoning. CTRA does not add a second spoken
sentence per action by default: the mock and typical models already mention the
action in the reply. Action confirmation audio is a deliberate future addition,
not a hidden side effect.

## Protocol

Server events:

| Event | Payload |
| --- | --- |
| `speech.start` | `id`, `text`, `engine`, `model`, `voice`, `language`, `trigger`, `source`, `chunk_count` |
| `speech.chunk` | `id`, `index`, `chunk_count`, `text`, `mime`, `duration_ms`, `audio` (base64) |
| `speech.final` | `id`, `text`, `index`, `chunk_count`, `engine`, `model`, `voice`, `language`, `mime`, `duration_ms`, `latency_ms`, `audio` (base64), `trigger`, `source` |
| `speech.failed` | `id`, `message` |
| `speech.stopped` | `id`, `reason` |
| `tts.status` | `engine`, `model`, `voices`, optional `degraded`, `reason` |

Client controls:

```json
{ "type": "control.speak", "text": "Optional text", "reasoning_id": "r_…" }
{ "type": "control.stop_speech" }
{ "type": "control.update_settings", "settings": { "speak_replies": true, "tts_voice": "Anna" } }
```

`control.speak` with neither text nor a reasoning id speaks the latest reasoning
reply. With no reasoning at all it emits a `warning` and does nothing.

REST:

```http
POST /api/sessions/{id}/speak
{ "text": "Hello", "voice": "Anna", "language": "de" }
```

The endpoint returns `{"status": "ok"}` after synthesis. Omit `text` to speak
the latest reasoning reply; a session with no reasoning returns `400`.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `CTRA_TTS_ENGINE` | `auto` | `auto`, `say`, `piper`, `espeak` or `mock` |
| `CTRA_TTS_VOICE` | empty | Default voice name; empty uses the system voice |
| `CTRA_TTS_PIPER_BIN` | empty | Optional path override for the `piper` binary |
| `CTRA_TTS_PIPER_MODEL_DIR` | `<data>/models/piper` | Directory containing Piper `.onnx` + `.onnx.json` voices |
| `CTRA_TTS_AUTO_SPEAK` | `false` | New sessions start with `speak_replies: true` |
| `CTRA_TTS_MAX_CHARS` | `600` | Hard cap on characters sent to a synthesizer |

Per-session settings:

| Field | Default | Notes |
| --- | --- | --- |
| `speak_replies` | process default | Automatic narration after reasoning |
| `tts_voice` | process default | Voice name from `/api/models` → `tts.voices` |

`GET /api/models` returns the active TTS engine, its model name, the installed
voices and the supported `tts_engines`.

## Tests

```bash
make test        # unit + integration, mock TTS
make test-e2e    # browser scenarios with a stubbed audio element
```

The Playwright suite stubs `HTMLMediaElement.play()` so it can assert that a
valid `data:audio/wav;base64,…` source was requested without needing an audio
device. It covers automatic narration, manual replay, stop/mute, German
language matching, settings persistence and a second viewer tab.

Manual QA:

- [ ] Voice on speaks the next reply; Voice off stops it.
- [ ] The speaker icon replays an older reply after a page reload.
- [ ] Stop speaking silences the reply but leaves Voice on.
- [ ] A German session uses a German voice when one is installed.
- [ ] A missing `say`/`espeak` binary degrades to the mock and shows a note.
- [ ] Two tabs receive the same speech event and each plays once.
- [ ] Browser autoplay rejection shows an actionable banner.

## Troubleshooting

**No audio, but the indicator says “speaking”** — check the system output
device and the browser tab volume. The server has already delivered the WAV.

**`tts: mock` in `/api/health`** — macOS needs `/usr/bin/say`; Linux needs
`espeak-ng` or `espeak` on `PATH`. Forcing `CTRA_TTS_ENGINE=say` without the
binary produces a note and falls back to the mock.

**The first reply is silent in Chrome** — browsers may block autoplay until the
page has a user gesture. Press **Voice on** or **Speak**, then retry.

**Docker has no voice** — the slim Linux image does not bundle `espeak-ng`. The
container therefore reports the mock engine; install `espeak-ng` in a derived
image or run the core on the host.

**German text with an English voice** — install a German system voice, or pick
one explicitly in Settings. `say -v '?'` lists voices on macOS.

## Limits

- Audio is delivered as one WAV per reply, not a streamed chunk sequence.
- There is no acoustic barge-in yet; cancellation is explicit (new reply, Stop,
  or Voice off).
- SSML, rate/pitch controls and per-action confirmation audio are future work.
- The mock is a diagnostic tone, not a speech model.
