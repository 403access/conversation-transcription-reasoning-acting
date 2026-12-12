---
sidebar_position: 6
title: Pipeline profiles
description: Named AI stacks and reasoning cadences for different scenarios.
---

# Pipeline profiles

A profile is a named, reusable bundle of three things:

1. **Model stack** — speech-to-text engine/model/language and the reasoning
   engine/model.
2. **Pipeline mode** — whether reasoning runs after every utterance, every N
   utterances, only on demand, or not at all.
3. **Tuning** — debounce window and context size.

Profiles are persisted on each session (`session.settings.profile`). They do
not change where the code runs; they change which local models a session asks
for and how aggressively it reasons.

## Profile catalog

| Profile | Pipeline | STT | Reasoning | Language | Best for |
| --- | --- | --- | --- | --- | --- |
| `balanced` *(default)* | Realtime | `base` | `llama3.2:3b` | Auto | Everyday local sessions |
| `low-latency` | Realtime | `tiny` | `llama3.2:3b` | Auto | Fast demos, slow CPUs |
| `german-office` | Realtime | `small` | `llama3.2:3b` | **de** | German meetings |
| `gemma-local` | Realtime | `base` | `gemma3:4b` | Auto | Multilingual local sessions |
| `quality-review` | Assist | `medium` | `qwen2.5:7b` | Auto | Recorded reviews, interviews |
| `gemma-quality` | Assist | `medium` | `gemma3:12b` | Auto | Gemma review of recordings |
| `digest` | Digest (every 4) | `base` | `llama3.2:3b` | Auto | Long meetings |
| `capture-only` | Capture | `base` | — | Auto | Transcripts only, no LLM |
| `offline-demo` | Realtime | mock | mock | Auto | Demos, CI, air-gapped machines |

The two Gemma profiles use Ollama's `gemma3` tags. Pull both checkpoints at once
with `make models-gemma` (or individually with `ollama pull gemma3:4b` and
`ollama pull gemma3:12b`).

## Pipeline modes

| Mode | `reasoning_enabled` | `auto_reason` | `reason_every` | Behaviour |
| --- | --- | --- | --- | --- |
| `realtime` | on | on | 1 | Reason after every closed utterance |
| `digest` | on | on | 4 | Reason after every fourth utterance |
| `assist` | on | off | — | Wait for **Reason now** / the API |
| `capture` | off | off | — | Transcribe and export only |

The reasoning pass is still debounced. A new utterance cancels the pending
pass, so quick exchanges do not queue duplicate analyses.

## Requirements and degradation

`GET /api/profiles` reports, per profile:

- `available` — whether the current process can satisfy the stack;
- `missing` — human-readable reasons, for example
  `run \`ollama pull qwen2.5:7b\``;
- `stack` and `pipeline_config` — the resolved values.

Requirements are evaluated against the process-wide engine detection:

| Situation | Result |
| --- | --- |
| faster-whisper not installed, profile wants it | unavailable; mock fallback if started |
| Ollama unreachable | unavailable; mock reasoning if started |
| Model tag not pulled | unavailable with the exact `ollama pull` command |
| Profile forces `mock` | always available, no downloads |
| `capture-only` | needs STT only, never touches an LLM |

The dashboard shows **Start (degraded)** for unavailable profiles. Starting
anyway is allowed: the runtime falls back per session and the session header
shows the effective engines, not the process defaults.

## Selecting a profile

### Dashboard

Open **Profiles**, review the stack and requirements, and press **Start
session**. The session title is derived from the profile name. The session
header shows `profile: <id>`, and **Settings** exposes the reasoning switch and
cadence.

### API

```bash
curl -s http://127.0.0.1:8787/api/profiles | jq

curl -s -X POST http://127.0.0.1:8787/api/sessions \
  -H 'content-type: application/json' \
  -d '{"profile": "german-office"}'
```

Explicit fields override the profile:

```json
{
  "profile": "german-office",
  "settings": {
    "asr_language": "de",
    "reason_every": 2
  }
}
```

Unknown profile ids return `400`.

### Environment default

```bash
export CTRA_PROFILE=german-office
```

`CTRA_PROFILE` selects the default profile for sessions created without an
explicit profile. An invalid value logs a warning and falls back to
`balanced`. Process-level `CTRA_ASR_*` / `CTRA_LLM_*` variables still provide
the fallback defaults for custom sessions, while profiles own the defaults for
new sessions.

## Scenario map

| Scenario | Recommended profile |
| --- | --- |
| German team stand-up | `german-office` |
| Multilingual stand-up on a Gemma stack | `gemma-local` |
| Live note-taking on a laptop | `balanced` |
| Demo on a machine without models | `offline-demo` |
| One-hour workshop | `digest` |
| Post-interview review with the operator in control | `quality-review` |
| Deeper review on a Gemma stack | `gemma-quality` |
| Compliance recording, no LLM allowed | `capture-only` |
| Constrained CPU / instant feedback | `low-latency` |

## Adding a profile

1. Create `services/core/src/ctra/profiles/<name>.py` exporting a `PROFILE`.
2. Register it in `PROFILES` in `services/core/src/ctra/profiles/__init__.py`.
3. Add a row to the catalog table above and, if relevant, the scenario map.
4. Extend `services/core/tests/test_profiles.py` with the invariant you care
   about (availability, language, cadence, required models).
5. Run `make test` and `make test-e2e`.

Profile ids are persisted on sessions; treat renames as breaking changes and
add a new id instead.
