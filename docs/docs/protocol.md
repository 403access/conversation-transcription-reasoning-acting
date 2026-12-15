---
sidebar_position: 5
title: Protocol reference
description: REST endpoints, WebSocket events and the action schema.
---

# Protocol reference

Base URL in development: `http://127.0.0.1:8787`. The dashboard proxies `/api`
and `/ws` to it, so browser code uses relative URLs.

## REST

### `GET /api/health`

```json
{
  "status": "ok",
  "version": "0.1.0",
  "engines": {
    "asr": { "engine": "mock", "model": "mock-asr-1", "local": true, "mock": true },
    "llm": { "engine": "mock", "model": "mock-reasoner-1", "local": true, "mock": true },
    "tts": {
      "engine": "mock",
      "model": "mock-tts-1",
      "local": true,
      "mock": true,
      "voices": [{ "name": "mock", "language": null }]
    },
    "notes": ["Ollama is not running; using mock reasoning"],
    "ollama_models": []
  }
}
```

### `GET /api/models`

Health payload plus `asr_models`, `asr_eval_models`, `asr_installed`,
`asr_model_options`, `asr_engines`, `llm_suggestions`, `asr_languages`,
`tts_engines` and `default_profile` for UI pickers. `asr_eval_models` adds the
native Apple Speech, Vosk and Cohere Transcribe choices used by
Accuracy/session ensemble selectors. `asr.available` lists the engines detected in this process. The active
TTS voices are under `tts.voices`.

### `POST /api/models/pull`

Starts an Ollama pull and proxies its progress as newline-delimited JSON:

```json
{"type": "progress", "model": "gemma3:4b", "status": "downloading", "total": 2470000000, "completed": 920000000}
{"type": "done", "model": "gemma3:4b", "models": ["gemma3:4b", "llama3.2:3b"]}
```

Ollama failures arrive as `{"type": "error", "detail": "..."}`. A successful
pull refreshes the installed-model list used by `/api/models` and switches the
process from mock reasoning to Ollama when auto-detection had fallen back.

### `GET /api/models/capabilities?model=…`

Best-effort metadata from Ollama's `/api/show`:

```json
{
  "model": "llava:7b",
  "available": true,
  "capabilities": ["completion", "vision"],
  "vision": true,
  "audio": false
}
```

The dashboard uses `vision` to decide whether to offer image attachments in the
chat preview and always offers voice input through the STT preview.

### `POST /api/models/chat`

Streams one preview conversation against a local Ollama model as newline-delimited
JSON:

```json
{"model": "llama3.2:3b", "messages": [{"role": "user", "content": "Hello"}]}
```

Events are `start` (effective engine/model), `delta` (text chunk), `done`, or
`error`. The `done` event carries `elapsed_ms`, `first_token_ms` and a `usage`
object with `prompt_tokens`, `completion_tokens` and `total_tokens` (plus
Ollama’s `load_ms`, `prompt_eval_ms`, `eval_ms` and `total_ms` when available).
Messages may carry up to four base64 `images` for vision models. When the
process runs with mock reasoning, the preview uses the deterministic mock
reasoner instead.

### `POST /api/models/transcribe?model=…&language=…&engine=…`

Accepts raw mono **int16 PCM at 16 kHz** as the request body, capped at two
minutes. `engine` is optional (`faster-whisper` or `sherpa-onnx`) and defaults
to the engine that owns the model id. It returns:

```json
{
  "text": "…",
  "language": "en",
  "engine": "faster-whisper",
  "model": "base",
  "latency_ms": 412,
  "audio_ms": 3000,
  "realtime_factor": 7.28,
  "chars": 94,
  "words": 16
}
```

The browser records through the existing AudioWorklet, so no server-side audio
decoding is needed. With mock ASR detected at startup the response says
`"engine": "mock"`.

### `POST /api/models/speak`

Synthesizes a short preview with the configured local TTS engine:

```json
{"text": "Hello", "voice": "Samantha", "language": "en"}
```

Returns base64 WAV audio plus `engine`, `model`, `voice`, `mime`,
`duration_ms`, `latency_ms`, `realtime_factor`, `chars` and `words`.

### `GET /api/profiles`

Returns the curated pipeline profiles and the current default:

```json
{
  "default": "balanced",
  "profiles": [
    {
      "id": "german-office",
      "name": "German Office",
      "name_de": "Deutsches Büro",
      "pipeline": "realtime",
      "stack": {
        "asr_engine": "auto",
        "asr_model": "small",
        "asr_ensemble": [],
        "asr_language": "de",
        "llm_engine": "auto",
        "llm_model": "llama3.2:3b"
      },
      "pipeline_config": {
        "reasoning_enabled": true,
        "auto_reason": true,
        "reason_every": 1,
        "reason_debounce_ms": 1300,
        "context_utterances": 10
      },
      "available": true,
      "missing": []
    }
  ]
}
```

`available` and `missing` are evaluated against the current process. Starting an
unavailable profile is allowed; the session degrades per engine and reports the
effective stack in `session.state`. Custom profiles carry `"custom": true` and a
compact `resources` estimate.

### `POST /api/profiles`

Create a local profile. The body accepts `id`, `name`, optional
`tagline`/`description`, `pipeline`, the engine and model fields, and the
pipeline tuning fields. Returns `201` with the profile payload; a reserved or
duplicate id returns `409`, invalid fields return `422`.

### `DELETE /api/profiles/{id}`

Deletes a custom profile (`204`). Built-in profiles return `409`; unknown ids
return `404`. Sessions keep the settings they were created with.

### `GET /api/system`

Detects the host and returns the model catalog used by the resource planner:

```json
{
  "system": {
    "platform": "Darwin",
    "machine": "arm64",
    "cpu": { "name": "Apple M3", "count": 8 },
    "memory": { "total": 25769803776, "available": 9773334528 },
    "disk": { "path": "./data", "total": 994662584320, "free": 18155802624 },
    "gpu": { "name": "Apple M3", "backend": "metal", "memory": 25769803776, "unified": true }
  },
  "catalog": { "asr_models": [], "llm_models": [], "asr_languages": [], "tts_engines": [] },
  "defaults": { "asr_engine": "auto", "asr_model": "base", "llm_engine": "auto", "llm_model": "llama3.2:3b", "num_ctx": 4096, "tts_engine": "auto" },
  "effective": { "asr_engine": "mock", "llm_engine": "mock", "ollama_models": [] }
}
```

### `POST /api/resources/estimate`

Accepts `asr_engine`, `asr_model`, `asr_ensemble`, `llm_engine`, `llm_model`,
`reasoning_enabled`, `num_ctx` and `tts_engine`, and returns the same `system`
object plus an `estimate` with required RAM and disk, per-component
breakdown, a `comfortable`/`tight`/`insufficient` verdict and machine warnings.

See [Pipeline profiles](./profiles.md) for the catalog, custom profiles and the
resource planner.

### `GET /api/sessions`

Returns sessions newest-first with `utterance_count`, `reasoning_count` and
`action_count`.

### `POST /api/sessions`

```json
{
  "title": "Product sync",
  "profile": "german-office",
  "settings": { "asr_language": "de", "reason_every": 2 }
}
```

`title`, `profile` and `settings` are optional. The profile supplies defaults;
only explicitly provided settings override it. Without a profile, the
`CTRA_PROFILE` default is used. Unknown profile ids return `400`. Returns
`201` with the session.

### `GET /api/sessions/{id}`

```json
{
  "session": { "id": "s_…", "title": "…", "status": "idle", "settings": {…} },
  "utterances": [],
  "reasoning": [],
  "actions": [],
  "artifacts": [],
  "audio": {
    "available": false,
    "url": "/api/sessions/s_…/audio",
    "size_bytes": 0,
    "duration_ms": 0,
    "sample_rate": 16000,
    "channels": 1,
    "bits_per_sample": 16,
    "mime": "audio/wav"
  }
}
```

### `PATCH /api/sessions/{id}`

Accepts `title` and/or a full `settings` object. Settings are persisted and
pushed to any live runtime.

### `DELETE /api/sessions/{id}`

`204` on success. Cascades to utterances, reasoning, actions and artifacts.

### `POST /api/sessions/{id}/reason`

```json
{ "prompt": "optional operator question" }
```

Runs one reasoning pass synchronously (events still stream over the socket) and
returns `{"status": "ok"}`. With no transcript and no prompt it is a no-op.
Capture-only profiles (`reasoning_enabled: false`) emit a `warning` event and
return without calling a model.

### `POST /api/sessions/{id}/speak`

```json
{ "text": "Optional text", "reasoning_id": "r_…", "voice": "Anna", "language": "de" }
```

Synthesizes a local voice reply and returns `{"status": "ok"}`. If `text` is
omitted, the reasoning record named by `reasoning_id` is used; if that is also
omitted, the latest reasoning reply is spoken. A session with neither text nor
reasoning returns `400`.

### `GET /api/sessions/{id}/export`

`text/markdown` with transcript, reasoning, actions and artifacts.

### `GET /api/sessions/{id}/audio`

Streams the recorded session audio as a 16 kHz mono WAV. Supports a single
`Range: bytes=…` request (including suffix ranges) so browser players can seek;
the full response is `200`, partial responses are `206`, invalid ranges are
`416`. A session without recorded audio returns `404`. Add `?download=true` to
send `Content-Disposition: attachment`.

### `GET /api/sessions/{id}/audio/info`

```json
{
  "available": true,
  "url": "/api/sessions/s_…/audio",
  "size_bytes": 192000,
  "duration_ms": 6000,
  "sample_rate": 16000,
  "channels": 1,
  "bits_per_sample": 16,
  "mime": "audio/wav"
}
```

The same `audio` object is included in `GET /api/sessions/{id}` and the
`session.snapshot` WebSocket event. While a session is listening, the server
also emits `audio.progress` about once per second as the recording grows.

### `GET /api/sessions/{id}/audio/clip?start_ms=…&end_ms=…`

Returns one short slice of the recording as a self-contained 16 kHz mono WAV.
The dashboard uses it for word-by-word playback, cutting each clip from the
current file so it also works while a live session is still appending audio.
Ranges are clamped to the recorded bytes and may be at most 15 seconds. An
empty or invalid range returns `400`; a session without recorded audio returns
`404`. The response is never cached.

### `GET /api/sessions/{id}/audio/peaks`

Returns a compact waveform overview of the recording. `buckets` controls the
resolution (32–2048, default 800) and each value is the loudest absolute sample
in its slice, normalized to `0…1`. Optional `start_ms` and `end_ms` query
parameters restrict the peaks to one timeline window, which the transcript uses
for per-utterance waveforms. A session without recorded audio returns `404`; the
response is not cached because the file grows while recording.

```json
{
  "available": true,
  "buckets": 800,
  "duration_ms": 112000,
  "start_ms": 0,
  "end_ms": 112000,
  "sample_rate": 16000,
  "peaks": [0.0, 0.12, 0.83, 0.0]
}
```

The dashboard draws these peaks above the audio player and uses them for
click-and-drag seeking, and renders the same waveform style per transcript row.

### `POST /api/sessions/{id}/benchmark`

Replays the stored recording through one or more ASR models and streams NDJSON
events:

```json
{
  "models": ["base", "small"],
  "language": null,
  "reference": "Optional ground-truth transcript"
}
```

`models` is ordered, de-duplicated and capped at eight. Omit `language` to use
the session's pinned language, or send `null`/`"auto"` to auto-detect. A
reference transcript is optional and only used to compute word error rate.

```json
{"type": "start", "models": ["base", "small"], "segments": 12, "recording_ms": 61400, "language": null, "reference": true}
{"type": "model.start", "model": "base", "engine": "faster-whisper", "effective_model": "base"}
{"type": "progress", "model": "base", "segments": 12, "index": 1, "start_ms": 320, "end_ms": 2140, "text": "…", "language": "en", "latency_ms": 284}
{"type": "model.done", "result": {"requested_model": "base", "avg_ms": 291.4, "p95_ms": 402.0, "realtime_factor": 8.1, "wer": 0.12, "…": "…"}}
{"type": "done", "benchmark": {"id": "b_…", "results": ["…"]}}
```

Concurrent benchmarks are not queued; start one at a time per session. When
faster-whisper is unavailable or the model is `mock`, the deterministic mock
transcriber is used and labelled in `engine`. Unexpected failures arrive as
`{"type": "error", "detail": "…"}`. Results are persisted under the session and
can be read back with `GET /api/sessions/{id}/benchmarks`.

### `GET /api/sessions/{id}/benchmarks`

Returns benchmark records oldest-first, each with the model list, reference,
recording duration, segment count, per-model results and `created_at`.

### `GET /api/eval/asr`

The last stored accuracy run over the committed film and meeting fixtures,
written by `POST /api/eval/asr` or by `make eval-asr`. Returns `404` until the
first run.
The document holds `generated_at`, `host`, the fixture list, every row
(`fixture`, `model`, `wer`, `p95_ms`, `realtime_factor`, `transcript`,
`reference`) and a per-model `summary`.

### `GET /api/eval/asr/status`

Optional progress of an externally started benchmark, read from
`data/evals/asr-status.json`: `running`, `models`, `completed`, `current` and
`queued`. Started models also report `progress` per model (`done`, `total`,
optional `duration_s` and `total_duration_s`) and `rows` with the clip-level
`EvalRow` entries accumulated so far. `make eval-asr` writes this file while
running and saves `asr.json` after each finished model. Returns
`{"running": false}` when no status file exists.

### `GET /api/eval/asr/fixtures`

Fixture metadata from the manifest: `id`, `profile` (`clean`, `accented`,
`noisy`), `language`, `duration_s`, `source` (title, year, licence and the
transcript provenance) and `has_thumbnail`. Available before any run, so the
page can render clip cards offline.

### `GET /api/eval/asr/fixtures/{id}/audio`

The 16 kHz mono WAV the harness scores. Public-domain film audio or a
CC BY 4.0 AMI meeting window.

### `GET /api/eval/asr/fixtures/{id}/thumbnail`

A 480 px JPEG still from the middle of a film scene, used by the dashboard
card. Meeting fixtures have no thumbnail.

### `POST /api/eval/asr`

Scores the committed fixtures with the requested models and streams NDJSON:

```json
{
  "models": ["base", "small"],
  "vad_threshold": 0.012,
  "silence_ms": 650,
  "max_utterance_ms": 15000
}
```

Thresholds are optional and default to the server configuration. Models the
server cannot load are rejected with `400` instead of silently falling back to
the mock engine.

```json
{"type": "start", "models": ["base", "small"], "fixtures": [{"id": "clean-interrogation", "…": "…"}]}
{"type": "fixture", "fixture": "clean-interrogation", "index": 1, "total": 7, "rows": [{"model": "base", "wer": 0.145, "…": "…"}]}
{"type": "done", "result": {"generated_at": "…", "summary": ["…"], "rows": ["…"]}}
```

The completed result is persisted to `data/evals/asr.json` and served by
`GET /api/eval/asr`. A run takes minutes on CPU; start one at a time.

### `GET /api/eval/asr/ensemble`

Offline ensemble comparison over the stored ASR evaluation transcript rows
without loading audio or models. Returns `404` until an evaluation exists.
The payload contains `generated_at`, `available_models`, `weights`, preset
`presets` (`quality`, `balanced`, `low-latency`, `english-vosk`, `german` when
present) and an initial `selection`. Pools require every selected candidate to
have stored rows for a fixture, so a German-only Cohere evaluation scopes the
`german` preset to the 253 German fixtures. Each selection has `models`, `primary`, `metrics`
(`wer`/`rover`, `best_single`, `best_single_model`, `oracle`, `gain`,
`primary_agreement_rate`, `clips`) and `breakdown` (`profile`, `language`).

### `POST /api/eval/asr/ensemble`

Recomputes a selection over the stored transcripts:

```json
{"models": ["small", "parakeet-tdt-0.6b-v3", "apple-speech"], "primary": "small"}
```

Returns the same `available_models`/`weights` envelope plus a `selection` with
per-clip `rows` (`reference`, `transcript`, fused `wer`, `best_single_wer`,
`oracle`, `primary_agreement` and per-model `candidates` with text, WER,
error, weight). Unknown model names produce `400`.

## WebSocket

Connect to `ws://127.0.0.1:8787/ws/{session_id}`. The server accepts, then sends:

1. `session.snapshot` — full persisted state.
2. `session.state` — status, engines, settings.
3. `presence` — number of connected clients.

Unknown session ids close with code `4404`.

### Client → server

| Frame | Payload |
| --- | --- |
| Binary | Mono int16 little-endian PCM at 16 kHz. Any chunk size; 100 ms is typical. The dashboard uses the session’s `audio_chunk_ms` setting (10–1000 ms, default 100). |
| Text | JSON control message |

Control messages:

```json
{ "type": "control.reason", "prompt": null }
{ "type": "control.speak", "text": "Optional text", "reasoning_id": "r_…" }
{ "type": "control.stop_speech" }
{ "type": "control.update_settings", "settings": { "context_utterances": 6 } }
{ "type": "control.ping" }
```

`update_settings` accepts a partial settings object and responds with
`session.settings`. Invalid values produce an `error` event.

### Server → client events

| Event | Payload |
| --- | --- |
| `session.snapshot` | `session`, `utterances`, `reasoning`, `actions`, `artifacts`, `audio` |
| `session.state` | `status`, effective `engines`, `settings` (incl. `profile`) |
| `session.settings` | `settings`, `engines` |
| `presence` | `clients` |
| `audio.level` | `rms` (0–1), `speaking` (bool) |
| `audio.progress` | `audio` metadata (`available`, `size_bytes`, `duration_ms`, …) |
| `utterance.final` | `utterance` (text, start/end ms, language, optional speaker, word timings, ASR latency, persisted optional `fusion`/`candidates`); ensemble runs also repeat `fusion` (`"rover"`) and `candidates` outcomes at the event top level |
| `transcript.partial` | `text`, `language`, `start_ms`, `end_ms` — volatile native-stream hypothesis; replaced by the next partial or cleared by `utterance.final` |
| `reasoning.start` | `id`, `trigger`, `engine`, `model` |
| `reasoning.delta` | `id`, `text` chunk |
| `reasoning.final` | `reasoning` record (latency, prompt/completion/total tokens), `pending_actions` |
| `reasoning.failed` | `id`, `message` |
| `action.proposed` | `action` |
| `action.executed` | `action` (with `latency_ms`), `artifact` or `null` |
| `speech.start` | `id`, `text`, `engine`, `model`, `voice`, `language`, `trigger`, `source`, `chars`, `words`, `chunk_count` |
| `speech.chunk` | `id`, `index`, `chunk_count`, `text`, `engine`, `model`, `voice`, `language`, `mime`, `duration_ms`, `latency_ms`, `audio` (base64), `trigger`, `source` |
| `speech.final` | `id`, `index`, `chunk_count`, `text`, `engine`, `model`, `voice`, `language`, `mime`, `duration_ms`, `latency_ms`, `realtime_factor`, `chars`, `words`, `audio` (base64), `trigger`, `source` |
| `speech.failed` | `id`, `message` |
| `speech.stopped` | `id`, `reason` |
| `tts.status` | `engine`, `model`, `voices`, optional `degraded`, `reason` |
| `asr.status` / `llm.status` | `engine`, `model`, optional `degraded`, `reason`; ensemble sessions report engine `ensemble` and a `primary+candidate` model label |
| `warning` / `error` | `message` |
| `pong` | `ts` |

Example utterance:

```json
{
  "type": "utterance.final",
  "utterance": {
    "id": "u_9f2c1a7b04de",
    "session_id": "s_2a51f6c0de91",
    "text": "Let's lock the vertical slice for Friday.",
    "start_ms": 4210,
    "end_ms": 7180,
    "language": "en",
    "speaker": null,
    "words": [
      { "text": "Let's", "start_ms": 4210, "end_ms": 4430 },
      { "text": "lock", "start_ms": 4440, "end_ms": 4680 },
      { "text": "the", "start_ms": 4690, "end_ms": 4780 },
      { "text": "vertical", "start_ms": 4790, "end_ms": 5200 },
      { "text": "slice", "start_ms": 5210, "end_ms": 5490 },
      { "text": "for", "start_ms": 5500, "end_ms": 5640 },
      { "text": "Friday.", "start_ms": 5650, "end_ms": 7180 }
    ],
    "latency_ms": 284,
    "created_at": "2026-12-12T17:04:22.118+00:00"
  }
}
```

## Action schema

The model may include a fenced block:

````text
```actions
[{"type": "note.add", "payload": {"text": "Lock the demo for Friday"}}]
```
````

Allowed types:

| Type | Payload | Effect |
| --- | --- | --- |
| `note.add` | `{ "text": string }` | Creates a `note` artifact |
| `task.create` | `{ "title": string }` | Creates a `task` artifact with `status: "todo"` |

Constraints:

- At most four actions are executed per reasoning pass.
- Unknown types or invalid payloads are rejected, persisted with
  `status: "rejected"` and reported in `action.executed`.
- Fenced blocks are stripped from the displayed reasoning text.

## Error handling

| Condition | Behaviour |
| --- | --- |
| Malformed JSON control frame | Ignored |
| Invalid settings | `error` event, state unchanged |
| ASR failure | Mock fallback, `asr.status` with `degraded: true`, `error` event |
| LLM failure | Mock fallback, `llm.status` with `degraded: true`, `reasoning.failed` |
| TTS failure | Mock fallback, `tts.status` with `degraded: true`, optional retry, `speech.failed` |
| Empty speak request | `warning` over WebSocket, `400` over REST |
| Unknown session | WebSocket close `4404`, REST `404` |
| Audio backlog | Oldest segment dropped, `warning` event |
