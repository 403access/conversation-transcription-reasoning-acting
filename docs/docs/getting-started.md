---
sidebar_position: 2
title: Getting started
description: Run the core service, the dashboard and the optional local models.
---

# Getting started

## Prerequisites

| Tool | Version | Why |
| --- | --- | --- |
| Node.js | 22+ | Dashboard, docs, marketing site, Playwright |
| npm | 10+ | Workspaces at the repository root |
| Python | 3.12+ | Core service (real STT wheels) |
| [uv](https://docs.astral.sh/uv/) | any recent | Python environment and runner |
| [Ollama](https://ollama.com) | optional | Real local reasoning |
| faster-whisper | optional extra | Real local speech-to-text |
| sherpa-onnx + Parakeet model | optional extra | Alternative CPU-only speech-to-text |
| `say` (macOS) or `espeak-ng` (Linux) | optional | Real local voice output |

:::tip No models yet?
You do not need Ollama, whisper or an OS voice to run CTRA. All three engines
fall back to deterministic mocks and the dashboard shows a "Mock engines active"
banner.
:::

## Install

```bash
git clone https://github.com/403access/conversation-transcription-reasoning-acting.git
cd conversation-transcription-reasoning-acting

npm install
uv sync --project services/core --group dev
```

## Run

```bash
make dev
```

This starts two processes:

| Process | URL | What it does |
| --- | --- | --- |
| Core (`uvicorn`) | http://127.0.0.1:8787 | REST + WebSocket, audio pipeline, SQLite |
| Dashboard (`vite`) | http://127.0.0.1:5173 | Microphone capture and live UI |

Open http://127.0.0.1:5173, press **New session**, then **Start listening**.
Allow microphone access. Speak; pause for roughly 0.7 seconds to close an
utterance.

Prefer separate terminals? `make dev-core` and `make dev-dashboard` do the same
thing independently.

## Enable the real engines

```bash
make models
```

That runs two commands:

```bash
uv sync --project services/core --group dev --extra stt
ollama pull llama3.2:3b
```

Restart the core. On startup the log line reports what was detected:

```
CTRA 0.1.0 ready · asr=faster-whisper/base · llm=ollama/llama3.2:3b
```

If faster-whisper is installed but the model has not been downloaded yet, the
first utterance triggers a download and may take noticeably longer. The default
`base` checkpoint is multilingual and includes German. Failures
degrade the session to mock ASR and surface the reason in the dashboard.

For a CPU-first alternative, install Parakeet through sherpa-onnx:

```bash
uv sync --project services/core --extra stt-sherpa
make models-sherpa
```

Restart the core, then choose **Settings → STT engine → sherpa-onnx**. See
[Configuration](./configuration.md#alternative-stt-engine-parakeet) for the
measured trade-offs.

To use the Gemma profiles, pull their reasoning checkpoints too:

```bash
make models-gemma
```

That runs `ollama pull gemma3:4b` and `ollama pull gemma3:12b`. The
[profile catalog](./profiles.md) lists which profile uses which checkpoint.

## German conversations

The default `base` model is multilingual and the language defaults to
auto-detect. For better German accuracy use `small`, or install the optional
Parakeet engine:

```bash
CTRA_ASR_MODEL=small CTRA_ASR_LANGUAGE=de make dev
```

Choose **Deutsch** per session in the dashboard, and switch the UI language with
the EN/DE toggle in the sidebar. Details: [German & multilingual](./german.md).

## Verify the installation

```bash
curl -s http://127.0.0.1:8787/api/health | jq
```

```json
{
  "status": "ok",
  "version": "0.1.0",
  "engines": {
    "asr": {
      "engine": "mock",
      "model": "mock-asr-1",
      "local": true,
      "mock": true,
      "available": ["mock"]
    },
    "llm": { "engine": "mock", "model": "mock-reasoner-1", "local": true, "mock": true },
    "notes": ["No local STT engine is available; using mock ASR ..."],
    "ollama_models": []
  }
}
```

## Run the tests

```bash
make test        # pytest: segmentation, actions, REST, WebSocket
make test-e2e    # Playwright: fake mic -> transcript -> reasoning -> actions
```

The e2e suite starts the core and dashboard itself. It uses mock engines and a
generated WAV as Chromium's fake audio device, so it is deterministic and works
offline.

## Build everything

```bash
make build
```

Produces `apps/dashboard/dist`, `docs/build` and `apps/marketing/dist`.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Dashboard says "Core service unreachable" | Start `make dev-core`; check port 8787. |
| "Microphone unavailable" | Grant permission in the browser; use `localhost` or `127.0.0.1` (secure contexts only). |
| No utterances appear | Your audio may be below the VAD threshold. Lower `CTRA_VAD_THRESHOLD` or increase input gain. |
| Reasoning stays on mock | Ollama is not reachable at `CTRA_OLLAMA_URL`, or no model is pulled. |
| First real transcription is slow | The whisper model is downloading; watch the uvicorn log. |
| Port already in use | `lsof -i :8787` / `lsof -i :5173`, or run with `--port`. |
