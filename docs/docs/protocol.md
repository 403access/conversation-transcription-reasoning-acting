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

Health payload plus `asr_models`, `llm_suggestions`, `asr_languages`,
`tts_engines` and `default_profile` for UI pickers. The active TTS voices are
under `tts.voices`.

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

Accepts `asr_engine`, `asr_model`, `llm_engine`, `llm_model`,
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
  "artifacts": []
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

## WebSocket

Connect to `ws://127.0.0.1:8787/ws/{session_id}`. The server accepts, then sends:

1. `session.snapshot` — full persisted state.
2. `session.state` — status, engines, settings.
3. `presence` — number of connected clients.

Unknown session ids close with code `4404`.

### Client → server

| Frame | Payload |
| --- | --- |
| Binary | Mono int16 little-endian PCM at 16 kHz. Any chunk size; 100 ms is typical. |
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
| `session.snapshot` | `session`, `utterances`, `reasoning`, `actions`, `artifacts` |
| `session.state` | `status`, effective `engines`, `settings` (incl. `profile`) |
| `session.settings` | `settings`, `engines` |
| `presence` | `clients` |
| `audio.level` | `rms` (0–1), `speaking` (bool) |
| `utterance.final` | `utterance` (text, start/end ms, language, optional speaker, ASR latency) |
| `reasoning.start` | `id`, `trigger`, `engine`, `model` |
| `reasoning.delta` | `id`, `text` chunk |
| `reasoning.final` | `reasoning` record, `pending_actions` |
| `reasoning.failed` | `id`, `message` |
| `action.proposed` | `action` |
| `action.executed` | `action`, `artifact` or `null` |
| `speech.start` | `id`, `text`, `engine`, `model`, `voice`, `language`, `trigger`, `source` |
| `speech.final` | `id`, `text`, `engine`, `model`, `voice`, `language`, `mime`, `duration_ms`, `audio` (base64), `trigger`, `source` |
| `speech.failed` | `id`, `message` |
| `speech.stopped` | `id`, `reason` |
| `tts.status` | `engine`, `model`, `voices`, optional `degraded`, `reason` |
| `asr.status` / `llm.status` | `engine`, `model`, optional `degraded`, `reason` |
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
