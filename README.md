# CTRA

**Conversation · Transcription · Reasoning · Acting** — a local-first voice loop.
A live microphone stream becomes a transcript, a local LLM reasons about the
recent conversation, and a small action layer executes what it proposes. Audio,
inference and state stay on your machine.

- **Local STT** with faster-whisper (CTranslate2) and a deterministic mock
  fallback.
- **Local reasoning** through Ollama, streamed token by token.
- **German and multilingual** — multilingual Whisper by default, language-locked
  reasoning, German action payloads and a complete EN/DE dashboard.
- **Pipeline profiles** — swap model stacks and reasoning cadences per scenario.
- **Validated actions** — notes and tasks written to SQLite, never shell access.
- **Live dashboard** for sessions, transcripts, reasoning traces and artifacts.
- **End-to-end tests** driven by a fake microphone in Playwright.
- **Docs + marketing site** deployed together to GitHub Pages.

```mermaid
flowchart LR
  MIC[Microphone] -->|16 kHz PCM| WS[WebSocket]
  WS --> VAD[Energy VAD]
  VAD --> ASR[faster-whisper]
  ASR --> LLM[Ollama]
  LLM --> ACT[Action executor]
  ACT --> DB[(SQLite)]
  ASR --> DASH[Dashboard]
  LLM --> DASH
  ACT --> DASH
```

## Quickstart

Requirements: Node 22+, Python 3.12+, [uv](https://docs.astral.sh/uv/).
Ollama and faster-whisper are optional.

```bash
git clone https://github.com/403access/conversation-transcription-reasoning-acting.git
cd conversation-transcription-reasoning-acting

npm install
uv sync --project services/core --group dev

make dev
```

Open <http://127.0.0.1:5173>, create a session and press **Start listening**.
Without real engines, CTRA labels the deterministic mocks and still runs the full
pipeline.

Enable real local models:

```bash
make models   # uv extra stt + ollama pull llama3.2:3b
```

Then restart the core. The startup log reports `asr=faster-whisper/…` and
`llm=ollama/…` when detection succeeds.

## Profiles

| Profile | Pipeline | Stack | Scenario |
| --- | --- | --- | --- |
| `balanced` | Realtime | base + llama3.2:3b | Everyday local sessions |
| `low-latency` | Realtime | tiny + llama3.2:3b | Fast demos, slow CPUs |
| `german-office` | Realtime | small, German + llama3.2:3b | German meetings |
| `quality-review` | Assist | medium + qwen2.5:7b | Manual review of recordings |
| `digest` | Every 4th utterance | base + llama3.2:3b | Long meetings |
| `capture-only` | Capture | base, no LLM | Transcripts without reasoning |
| `offline-demo` | Realtime | mocks | Demos, CI, air-gapped machines |

Select a profile per session in the dashboard, with `POST /api/sessions`, or set
`CTRA_PROFILE=<id>` for the default. Details:
[docs/profiles](https://403access.github.io/conversation-transcription-reasoning-acting/docs/profiles/).

## Project layout

| Path | What lives there |
| --- | --- |
| `services/core` | FastAPI service: audio segmenter, ASR, Ollama, actions, SQLite |
| `apps/dashboard` | React + Vite dashboard: mic capture, live transcript, reasoning, settings |
| `apps/marketing` | Astro static marketing site (GitHub Pages) |
| `docs` | Docusaurus documentation and ADRs |
| `e2e` | Playwright suite, fake-audio fixture and config |
| `roadmap` | High-level tasks, each with its own sub-roadmap |
| `.github/workflows` | CI and Pages deployment |

## Documentation

- **Docs site (deployed):** <https://403access.github.io/conversation-transcription-reasoning-acting/docs/>
- **Marketing site:** <https://403access.github.io/conversation-transcription-reasoning-acting/>
- **Roadmap:** [`roadmap/`](./roadmap) — seven tasks with checklists and
  acceptance criteria.
- **German guide:** [`docs/docs/german.md`](./docs/docs/german.md)
- **Protocol:** [`docs/docs/protocol.md`](./docs/docs/protocol.md)

## Testing

```bash
make test        # pytest: segmenter, actions, REST, WebSocket pipeline
make test-e2e    # Playwright: fake mic -> transcript -> reasoning -> actions
make lint        # ruff + TypeScript
make build       # dashboard, docs, marketing site
```

Tests never download models and never call a network service. The e2e run starts
its own core and dashboard and injects a generated WAV as Chromium's microphone.

## Configuration

Everything has a working default. See [`.env.example`](./.env.example) and
[docs/configuration.md](./docs/docs/configuration.md).

| Variable | Default |
| --- | --- |
| `CTRA_PROFILE` | `balanced` |
| `CTRA_ASR_ENGINE` | `auto` (`faster-whisper` or `mock`) |
| `CTRA_LLM_ENGINE` | `auto` (`ollama` or `mock`) |
| `CTRA_ASR_MODEL` | `base` (multilingual) |
| `CTRA_ASR_LANGUAGE` | `auto` |
| `CTRA_LLM_MODEL` | `llama3.2:3b` |
| `CTRA_LLM_NUM_CTX` | `4096` |
| `CTRA_DATA_DIR` | `./data` |
| `CTRA_REASON_DEBOUNCE_MS` | `1500` |

## Status

v0.1 is a working vertical slice, not a production release. It is
single-process, unauthenticated and pre-1.0. The [roadmap](./roadmap) names the
gaps and the order they will be closed.

## License

MIT © 2026 CTRA contributors
