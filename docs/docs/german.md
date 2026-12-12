---
sidebar_position: 3
title: German & multilingual
description: German conversations end-to-end — speech, reasoning, actions and UI.
---

# German and multilingual support

CTRA treats German as a first-class language across the whole loop:

| Stage | German support |
| --- | --- |
| Speech-to-text | Multilingual Whisper models; `base` is the default |
| Language selection | Per session: Deutsch, auto-detect or any other language |
| Reasoning | The prompt pins the reply to the transcript language |
| Actions | Notes and tasks are written in the conversation language |
| Dashboard | Full EN/DE interface with a persisted switch |
| Mock engines | German transcript phrases and German mock reasoning |
| Tests | German end-to-end spec in Playwright |
| Docs & marketing | German setup guide and a German landing page |

## Quick setup

```bash
ollama pull llama3.2:3b
uv sync --project services/core --group dev --extra stt
make dev
```

Then in the dashboard:

1. Open **Settings** in a session.
2. Set **ASR model** to `base`, `small` or `medium`. The `.en` variants are
   English-only and trigger a warning with a non-English language selected.
3. Set **Language** to **Deutsch**, or keep **Automatisch** to let Whisper detect
   it per utterance. New sessions started from the dashboard inherit the UI
   language, so a German interface creates German sessions by default.
4. Press **Zuhören starten** (or switch the whole UI to German with the EN/DE
   switch in the sidebar).

Or start from the **German Office** profile in the dashboard: `small` Whisper,
German pinned, ten utterances of context and a slower debounce.

Prefer environment defaults?

```bash
export CTRA_ASR_MODEL=small
export CTRA_ASR_LANGUAGE=de
make dev-core
```

## How language flows through the pipeline

```mermaid
flowchart LR
  A[German speech] --> B[Whisper multilingual]
  B -->|language=de| C[utterance.final]
  C --> D[Reasoning prompt: Response language: de]
  D --> E[German reply + German action payloads]
  E --> F[(notes & tasks)]
```

- **ASR** records the detected or configured language on every utterance.
- **Reasoning** resolves the response language from the session setting, then
  from the most recent detected utterance. The user message includes
  `Response language: de`, and the system prompt requires the model to answer in
  the transcript language.
- **Actions** are just data, so the model writes German note text and task
  titles; the executor does not translate or rewrite them.
- **Mocks** switch to German when the session language is `de`, which is what
  the German Playwright spec asserts.

## Model guidance

| Model | Size | German quality | Notes |
| --- | --- | --- | --- |
| `tiny` | ~75 MB | Basic | Fastest; good for demos |
| `base` | ~145 MB | Usable | Default; multilingual |
| `small` | ~485 MB | Good | Recommended for German meetings |
| `medium` | ~1.5 GB | Very good | Slower on CPU |
| `large-v3` | ~3 GB | Best | Needs a strong GPU/Mac |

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
