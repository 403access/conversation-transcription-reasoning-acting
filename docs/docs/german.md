---
sidebar_position: 3
title: German & multilingual
description: German conversations end-to-end — speech, reasoning, actions and UI.
---

# German and multilingual support

CTRA treats German as a first-class language across the whole loop:

| Stage | German support |
| --- | --- |
| Speech-to-text | Multilingual Whisper models plus optional Parakeet TDT v3; `base` is the default |
| Language selection | Per session: Deutsch, auto-detect or any other language |
| Reasoning | The prompt pins the reply to the transcript language |
| Actions | Notes and tasks are written in the conversation language |
| Voice output | A matching German OS voice is selected when one is installed |
| Dashboard | Full EN/DE interface with a persisted switch |
| Mock engines | German transcript phrases, German mock reasoning and a mock tone |
| Tests | German end-to-end specs for reasoning and spoken replies |
| Docs & marketing | German setup guide and a German landing page |

## Quick setup

```bash
ollama pull llama3.2:3b
uv sync --project services/core --group dev --extra stt
make dev
```

Then in the dashboard:

1. Open **Settings** in a session.
2. Keep **STT engine** on `auto`/`faster-whisper` and set **ASR model** to
   `base`, `small` or `medium`, or install the optional Parakeet model
   (`make models-sherpa`) and choose **STT engine → sherpa-onnx**. The `.en`
   variants are English-only and trigger a warning with a non-English language
   selected.
3. Set **Language** to **Deutsch**, or keep **Automatisch** to let the engine
   detect it per utterance. New sessions started from the dashboard inherit the
   UI language, so a German interface creates German sessions by default.
4. Press **Zuhören starten** (or switch the whole UI to German with the EN/DE
   switch in the sidebar).

Or start from the **German Office** profile in the dashboard: `small` Whisper,
German pinned, ten utterances of context and a slower debounce. For a Gemma
stack with broader multilingual coverage, use **Gemma Local**
(`base` + `gemma3:4b`) or **Gemma Quality** (`medium` + `gemma3:12b`, on-demand
analysis); pull the checkpoints with `make models-gemma`.

Prefer environment defaults?

```bash
export CTRA_ASR_MODEL=small
export CTRA_ASR_LANGUAGE=de
make dev-core
```

## How language flows through the pipeline

```mermaid
flowchart LR
  A[German speech] --> B[Whisper or Parakeet]
  B -->|language=de| C[utterance.final]
  C --> D[Reasoning prompt: Response language: de]
  D --> E[German reply + German action payloads]
  E --> F[(notes & tasks)]
  E --> G[Local German voice]
```

- **ASR** records the detected or configured language on every utterance.
- **Reasoning** resolves the response language from the session setting, then
  from the most recent detected utterance. The user message includes
  `Response language: de`, and the system prompt requires the model to answer in
  the transcript language.
- **Actions** are just data, so the model writes German note text and task
  titles; the executor does not translate or rewrite them.
- **Voice output** reuses the same resolved language. On macOS, a `de_DE` voice
  such as Anna or Eddy is chosen automatically when the session language is `de`;
  the spoken text is the German reasoning reply.
- **Mocks** switch to German when the session language is `de`, which is what
  the German Playwright specs assert.

## German voice output

Enable **Stimme an** in the session header, or set `CTRA_TTS_AUTO_SPEAK=true`.
The German reasoning reply is then spoken locally. To pick a specific voice, open
**Einstellungen → Stimme**; installed German voices appear with their `de_DE`
locale. See [Local voice output](./voice.md) for engine and troubleshooting
details.

## Model guidance

| Model | Size | German quality | Notes |
| --- | --- | --- | --- |
| `tiny` | ~75 MB | Basic | Fastest; good for demos |
| `base` | ~145 MB | Usable | Default; multilingual |
| `small` | ~485 MB | Good | Better than `base`, still slow on CPU |
| `medium` | ~1.5 GB | Very good | Slower on CPU |
| `large-v3` | ~3 GB | Best | Needs a strong GPU/Mac |
| **`parakeet-tdt-0.6b-v3`** | **~640 MB** | **Very good** | **sherpa-onnx, CPU int8, 25 European languages; measured ~0.03–0.05 RTF on the M3, better German output than `base`/`small`** |

`tiny.en`, `base.en` and `small.en` are English-only checkpoints. The dashboard
warns when one is selected and the interface shows the English-only note in the
docs and runtime page.

## UI language

The sidebar EN/DE switch changes all dashboard strings, date formatting and
relative times immediately. The choice is stored in `localStorage` and the
document `lang` attribute is updated for assistive technology. On first visit the
UI follows the browser locale (`de-*` → German).

The marketing site has a [German landing page](https://403access.github.io/conversation-transcription-reasoning-acting/de/) as well.

## What is intentionally not translated

- Engine names, model tags and environment variable names stay technical.
- Server-side engine notes (for example the faster-whisper install hint) are
  English log-style text; the dashboard shows a translated summary instead.
- Documentation prose is English; this page is the German-specific guide.
