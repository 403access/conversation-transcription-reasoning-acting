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
| `qwen-local` | Realtime | `base` | `qwen3.5:4b` | Auto | Modern Apache-2.0 live loop |
| `low-latency` | Realtime | `tiny` | `qwen3.5:2b` | Auto | Fast demos, slow CPUs |
| `german-office` | Realtime | `small` | `llama3.2:3b` | **de** | German meetings (legacy baseline) |
| `german-realtime` | Realtime | Apple Speech + Cohere/turbo/Parakeet/medium ensemble | `granite4.2:3b` | **de** | German real-time ensemble (4.94% measured WER) |
| `granite-german` | Realtime | `small` | `granite4.2:3b` | **de** | German-first Apache-2.0 office stack |
| `parakeet` | Realtime | Parakeet TDT v3 | `llama3.2:3b` | Auto | Fast, accurate English on CPU |
| `apple-speech` | Realtime | Apple Speech | `llama3.2:3b` | **en** | Fastest native English on macOS 27+ |
| `gemma-local` | Realtime | `base` | `gemma4:e4b` | Auto | Apache-2.0 multilingual Gemma 4 sessions |
| `quality-review` | Assist | `medium` | `qwen3.5:9b` | Auto | Recorded reviews, interviews |
| `gemma-quality` | Assist | `medium` | `gemma4:12b` | Auto | Gemma 4 review of recordings |
| `digest` | Digest (every 4) | `base` | `llama3.2:3b` | Auto | Long meetings |
| `capture-only` | Capture | `base` | — | Auto | Transcripts only, no LLM |
| `offline-demo` | Realtime | mock | mock | Auto | Demos, CI, air-gapped machines |

Pull the newer reasoning stacks with `make models-qwen` (`qwen3.5:2b`,
`qwen3.5:4b`, `qwen3.5:9b`), `make models-granite` (`granite4.2:3b`,
`granite4.2:8b`) or `make models-gemma` (`gemma4:e4b`, `gemma4:12b`).
Thinking modes default to `off` for live profiles; set `CTRA_LLM_THINK=low` or
higher for on-demand review if a model supports it.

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
| No real STT engine installed, profile wants one | unavailable; mock fallback if started |
| faster-whisper requested but missing | unavailable; mock fallback if started |
| sherpa-onnx requested but package/model missing | unavailable with the `make models-sherpa` hint |
| Ollama unreachable | unavailable; mock reasoning if started |
| Model tag not pulled | unavailable with the exact `ollama pull` command |
| Profile forces `mock` | always available, no downloads |
| `capture-only` | needs STT only, never touches an LLM |

The dashboard shows **Start (degraded)** for unavailable profiles. Starting
anyway is allowed: the runtime falls back per session and the session header
shows the effective engines, not the process defaults.

## Custom profiles

The **Profiles** page has a **New profile** button. A custom profile bundles the
same fields as a built-in one: an STT model, an Ollama model, a pipeline cadence,
context size and the reasoning switch. Saving it writes
`<CTRA_DATA_DIR>/profiles.json`; the file is read again on the next start.

Custom profiles appear in the gallery with a **local** tag and can be deleted
again. Built-in ids are reserved, so `balanced`, `low-latency` and the other
shipped profiles cannot be overwritten or removed. Changing a custom profile's
fields later means saving a new profile with a new id; sessions keep the
settings they were created with.

```bash
curl -s -X POST http://127.0.0.1:8787/api/profiles \
  -H 'content-type: application/json' \
  -d '{
    "id": "interview-stack",
    "name": "Interview Stack",
    "pipeline": "realtime",
    "asr_model": "small",
    "llm_model": "gemma3:4b",
    "reasoning_enabled": true,
    "auto_reason": true,
    "reason_every": 1,
    "context_utterances": 10,
    "reason_debounce_ms": 1200
  }'

curl -s -X DELETE http://127.0.0.1:8787/api/profiles/interview-stack
```

Accepted fields:

| Field | Values |
| --- | --- |
| `id` | lowercase letters, digits and dashes, 2–32 chars; must be unused |
| `name`, `tagline`, `description` | display copy (the tagline and description get a generated default) |
| `pipeline` | `realtime`, `digest`, `assist`, `capture` |
| `asr_engine`, `llm_engine` | `auto`, `faster-whisper` / `sherpa-onnx` / `apple-speech` / `ollama`, or `mock` |
| `asr_model` | any Whisper size, `parakeet-tdt-0.6b-v3` for sherpa-onnx, `apple-speech` for Apple, `vosk-model-small-en-us-0.15` for Vosk, or `cohere-transcribe-14-lang` for Cohere |
| `asr_ensemble` | optional list of extra ASR models to fuse with the primary model |
| `asr_language` | a short code such as `de` or `en`, or `null` for auto-detect |
| `llm_model` | any model tag present in Ollama, for example `gemma3:4b` |
| `reasoning_enabled`, `auto_reason` | booleans; `capture` always disables reasoning |
| `reason_every` | 1–10 |
| `reason_debounce_ms` | 250–15000 |
| `context_utterances` | 1–50 |

## Resource planning

Before a session starts, the **Resources** page answers whether this machine can
actually serve a stack. It detects the CPU, total and currently available RAM,
free disk and GPU, then estimates the stack's footprint:

- **Whisper** — disk size and peak RSS per model size.
- **Ollama** — checkpoint size, weights in memory and the KV cache for the
  selected context window (4096 tokens keeps a 3B model near 2.6 GB).
- **Runtime and voice output** — a fixed overhead for the core process and the
  local TTS engine.

The calculator shows three verdicts:

| Verdict | Meaning |
| --- | --- |
| **Runs comfortably** | Memory, disk and CPU have headroom for the stack. |
| **Runs, with caveats** | It fits, but RAM, disk, CPU or GPU are close to a limit. |
| **Not enough resources** | The stack needs more memory or disk than the machine has right now. |

Each profile card also carries a compact estimate (required RAM, download size,
verdict) for the process context window. Available RAM and free disk are read
live, so the numbers move when other applications close.

The same data is available over HTTP:

```bash
curl -s http://127.0.0.1:8787/api/system | jq

curl -s -X POST http://127.0.0.1:8787/api/resources/estimate \
  -H 'content-type: application/json' \
  -d '{
    "asr_engine": "auto",
    "asr_model": "base",
    "llm_engine": "auto",
    "llm_model": "gemma3:4b",
    "reasoning_enabled": true,
    "num_ctx": 4096,
    "tts_engine": "auto"
  }' | jq .estimate
```

Estimates are planning numbers from the project's hardware analysis, not
benchmarks of the exact model version installed. Treat a *comfortable* result as
a green light and a *tight* result as a reason to lower the context window,
choose a smaller Whisper size or close other applications.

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
| German accuracy-first / sub-5% realtime ensemble | `german-realtime` |
| Multilingual stand-up on a Gemma stack | `gemma-local` |
| Live note-taking on a laptop | `balanced` |
| Demo on a machine without models | `offline-demo` |
| One-hour workshop | `digest` |
| Post-interview review with the operator in control | `quality-review` |
| Deeper review on a Gemma stack | `gemma-quality` |
| Compliance recording, no LLM allowed | `capture-only` |
| Constrained CPU / instant feedback | `low-latency` |

## Adding a built-in profile

Custom profiles created in the dashboard are the normal path for one-off
setups. A profile that should ship with the project lives in Python:

1. Create `services/core/src/ctra/profiles/<name>.py` exporting a `PROFILE`.
2. Register it in `PROFILES` in `services/core/src/ctra/profiles/__init__.py`.
3. Add a row to the catalog table above and, if relevant, the scenario map.
4. Extend `services/core/tests/test_profiles.py` with the invariant you care
   about (availability, language, cadence, required models).
5. Run `make test` and `make test-e2e`.

Profile ids are persisted on sessions; treat renames as breaking changes and
add a new id instead. Built-in ids are also reserved against custom profiles.
