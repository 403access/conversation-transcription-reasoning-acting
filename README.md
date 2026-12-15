# CTRA

**Conversation · Transcription · Reasoning · Acting** — a local-first voice loop.
A live microphone stream becomes a transcript, a local LLM reasons about the
recent conversation, and a small action layer executes what it proposes. Audio,
inference and state stay on your machine.

![CTRA live session workspace in English in the horizontally stacked layout with the Präsentation layout profile selected](apps/marketing/public/session-live.png)

- **Local STT** with faster-whisper (CTranslate2), optional Parakeet TDT v3
  through sherpa-onnx, optional Apple SpeechAnalyzer on macOS 27+, and a
  deterministic mock fallback. Pin the expected language per session when
  auto-detection is not wanted.
- **Recorded audio and interactive playback** — the raw 16 kHz stream is
  persisted before segmentation, can be replayed or downloaded as WAV, and can
  be re-benchmarked through different Whisper models with latency percentiles
  and optional WER. Transcript rows and individual words play the matching
  audio, with the active range highlighted on live waveforms.
- **Local reasoning** through Ollama, streamed token by token, with optional
  thinking levels and stored system-prompt, model-input, output, timing and
  token records for every reasoning entry.
- **Local voice output** with macOS `say`, optional Piper neural voices, Linux
  `espeak-ng` or a deterministic mock; automatic narration, replay, stop and
  per-session voices.
- **German and multilingual** — multilingual Whisper by default, optional
  Parakeet TDT v3 on CPU, language-locked reasoning, language-matched voices,
  German action payloads and a complete EN/DE dashboard.
- **Pipeline profiles** — swap model stacks and reasoning cadences per scenario,
  or create and keep your own from the dashboard.
- **Resource planner** — compare the RAM, disk and CPU a stack needs with what
  this machine can actually serve.
- **Model catalogue** — routed Overview, STT, Reasoning, TTS and Support tabs with
  search, filters, sorting, grouping, detail sidebars, local installs and model
  previews (chat, microphone transcription, voice preview).
- **Accuracy lab** — dedicated ASR and reasoning accuracy routes, Overview,
  Content and Analysis tabs, a 500-clip human-transcribed catalogue across twelve
  languages with filters and grouping, WER/p95/RTF breakdown charts, per-clip
  results and a sidebar detail view.
- **Configurable Live workspace** — choose visible areas from previews, switch
  between default and horizontally stacked layouts, use rounded or rectangular
  joined styling, merge the microphone level, time range and conversation map
  into one shared-axis timeline, and drag splitters between areas. Layout
  profiles are explicit: save, switch, overwrite, rename, delete or reset to the
  default layout; unsaved changes are never persisted automatically.
- **Inspectable session review** — session details sidebar with export, clickable
  transcript, reasoning, action, artifact and processing entries opening detail
  sidebars with grouped fact tables, structured action payloads, a raw-code
  toggle and JSON syntax highlighting, plus speaker labels and per-session audio
  waveforms.
- **Validated actions** — notes and tasks written to SQLite, never shell access.
- **Navigation** — Home, Sessions, Flow, Profiles, Models, Accuracy, Resources and
  Runtime pages, a collapsible sidebar and full EN/DE localisation.
- **End-to-end tests** driven by a fake microphone and stubbed audio in Playwright.
- **Docs + marketing site** deployed together to GitHub Pages.

```mermaid
flowchart LR
  MIC[Microphone] -->|16 kHz PCM| WS[WebSocket]
  WS -->|append first| REC[(PCM recording)]
  WS --> VAD[Energy VAD]
  VAD --> ASR[faster-whisper / Parakeet]
  ASR --> LLM[Ollama]
  LLM --> ACT[Action executor]
  LLM --> TTS[Local TTS]
  ACT --> DB[(SQLite)]
  REC -->|replay + benchmarks| DASH[Dashboard]
  ASR --> DASH
  LLM --> DASH
  ACT --> DASH
  TTS --> DASH
```

## Quickstart

Requirements: Node 22+, Python 3.12+, [uv](https://docs.astral.sh/uv/).
Ollama, faster-whisper and sherpa-onnx are optional.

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

Prefer containers? The whole stack also runs isolated:

```bash
docker compose up --build     # dashboard on http://127.0.0.1:8090
```

See [Docker](#docker) below and [docs/docker.md](./docs/docs/docker.md).

Enable real local models:

```bash
make models   # uv extra stt + ollama pull llama3.2:3b
make models-gemma   # optional: gemma3:4b and gemma3:12b
make models-sherpa  # optional: Parakeet TDT v3 for sherpa-onnx
uv sync --python 3.12 --project services/core --extra stt-vosk
make models-vosk    # optional: Vosk small English model for the traditional voter
make models-cohere  # optional: Cohere Transcribe 14-lang ONNX model (sherpa-onnx)
make native-build   # optional: Apple SpeechAnalyzer helper (macOS 27+)
```

Then restart the core. The startup log reports `asr=faster-whisper/…` and
`llm=ollama/…` when detection succeeds. Select **STT engine → sherpa-onnx** in a
session's Settings panel to use the optional CPU-only Parakeet model, or
**apple-speech** on macOS 27+ after `make native-build`. With `auto`, a pinned
`CTRA_ASR_LANGUAGE` plus the native helper selects Apple Speech automatically.

## Profiles

| Profile | Pipeline | Stack | Scenario |
| --- | --- | --- | --- |
| `balanced` | Realtime | base + llama3.2:3b | Everyday local sessions |
| `qwen-local` | Realtime | base + qwen3.5:4b | Modern Apache-2.0 multilingual live loop |
| `low-latency` | Realtime | tiny + qwen3.5:2b | Fast demos, slow CPUs |
| `german-office` | Realtime | small, German + llama3.2:3b | German meetings (legacy baseline) |
| `german-realtime` | Realtime | Apple Speech primary + Cohere/turbo/Parakeet/medium ensemble, German + granite4.2:3b | German sub-5% realtime ensemble (4.94% measured WER) |
| `granite-german` | Realtime | small, German + granite4.2:3b | German-first Apache-2.0 office stack |
| `parakeet` | Realtime | Parakeet TDT v3 + llama3.2:3b | Fast, accurate English on CPU |
| `apple-speech` | Realtime | Apple Speech + llama3.2:3b | Fastest native English on macOS 27+ |
| `gemma-local` | Realtime | base + gemma4:e4b | Apache-2.0 multilingual Gemma 4 sessions |
| `quality-review` | Assist | medium + qwen3.5:9b | Manual review of recordings |
| `gemma-quality` | Assist | medium + gemma4:12b | Gemma 4 review of recordings |
| `digest` | Every 4th utterance | base + llama3.2:3b | Long meetings |
| `capture-only` | Capture | base, no LLM | Transcripts without reasoning |
| `offline-demo` | Realtime | mocks | Demos, CI, air-gapped machines |

Select a profile per session in the dashboard, with `POST /api/sessions`, or set
`CTRA_PROFILE=<id>` for the default. The **Profiles** page also lets you create a
custom profile; it is stored in `<CTRA_DATA_DIR>/profiles.json`. **Resources**
shows this machine's CPU, RAM, disk and GPU next to a live estimate for any
stack you assemble. Details:
[docs/profiles](https://403access.github.io/conversation-transcription-reasoning-acting/docs/profiles/).

## Dashboard

- **Live workspace** — resizable areas with draggable splitters, preview-based
  visible-area selection, default and horizontally stacked layouts, rounded and
  rectangular joined styles, merged timeline mode and explicit layout profiles.
- **Session review** — click transcript rows or word timings to play audio,
  inspect waveform clip ranges, export session details and open dedicated
  sidebars for transcripts, reasoning, actions, artifacts and processing entries.
- **Models and accuracy** — browse and preview local models, run multi-model ASR
  benchmarks, compare reasoning models, filter and group the media catalogue and
  inspect per-clip results, latency and token metrics.
- **Profiles and resources** — create custom pipeline profiles and compare their
  estimated RAM, disk and CPU requirements with the current machine.

## Project layout

| Path | What lives there |
| --- | --- |
| `services/core` | FastAPI service: audio segmenter, ASR, Ollama, local TTS, actions, SQLite |
| `apps/dashboard` | React + Vite dashboard: mic capture, live transcript, reasoning, settings |
| `apps/marketing` | Astro static marketing site (GitHub Pages) |
| `docs` | Docusaurus documentation and ADRs |
| `e2e` | Playwright suite, fake-audio fixture and config |
| `roadmap` | High-level tasks, each with its own sub-roadmap |
| `.github/workflows` | CI and Pages deployment |
| `docker-compose.yml` | Isolated stack: core + dashboard (+ optional Ollama overlay) |

## Docker

Two containers, no host Python or Node needed:

```bash
docker compose up --build      # dashboard http://127.0.0.1:8090, core :8787
docker compose logs -f core    # engine detection, transcripts, errors
```

- **core** — Python 3.12 slim, `faster-whisper` with the multilingual `base`
  model (int8, CPU), SQLite and Whisper weights in named volumes.
- **dashboard** — Vite build served by nginx, which proxies `/api` and `/ws` to
  core on the same origin. Microphone capture stays in your browser.

Reasoning uses the Ollama on your host through `host.docker.internal`; if none is
running the session degrades to the mock reasoner and says so in the UI. For a
fully self-contained stack (bundled Ollama, model pulled on first run):

```bash
make docker-up-ollama        # docker compose -f docker-compose.yml -f docker-compose.ollama.yml up --build -d
```

Useful targets: `make docker-up`, `make docker-down` (keeps data), `make docker-reset`
(deletes data and model volumes). Override ports with `CTRA_HTTP_PORT` and
`CTRA_CORE_PORT`; the main `CTRA_*` settings from [`.env.example`](./.env.example)
are passed through, except the Ollama URL, which must be reachable from inside
the container (`CTRA_DOCKER_OLLAMA_URL`).

Smoke-test a running stack with real speech in a 16 kHz WAV:

```bash
uv run --project services/core python e2e/scripts/stream_wav.py \
  --url http://127.0.0.1:8090 --wav /tmp/ctra-test.wav
```

Open the dashboard on `localhost`/`127.0.0.1` only — `getUserMedia` requires a
secure context, so a LAN IP will not give you a microphone. Full details and
troubleshooting: [docs/docker.md](./docs/docs/docker.md).

## Documentation

- **Docs site (deployed):** <https://403access.github.io/conversation-transcription-reasoning-acting/docs/>
- **Marketing site:** <https://403access.github.io/conversation-transcription-reasoning-acting/>
- **Roadmap:** [`roadmap/`](./roadmap) — seven tasks with checklists and
  acceptance criteria.
- **Performance:** [`docs/docs/performance.md`](./docs/docs/performance.md) —
  latency budget, measured costs and the ranked improvement plan.
- **Native performance plan:** [`NATIVE_PERFORMANCE_PLAN.md`](./NATIVE_PERFORMANCE_PLAN.md) —
  what changed after the first pass, current regressions, and whether to go
  native for ASR or the whole app.
- **German guide:** [`docs/docs/german.md`](./docs/docs/german.md)
- **Protocol:** [`docs/docs/protocol.md`](./docs/docs/protocol.md)
- **Model options (Dec 2026 research):** [`MODEL_OPTIONS_ANALYSIS.md`](./MODEL_OPTIONS_ANALYSIS.md) and the docs page [`docs/docs/model-options.md`](./docs/docs/model-options.md) — local reasoning, embedding, VAD, diarization, STT and TTS alternatives with benchmark and licence notes.

## Testing

```bash
make test        # pytest: segmenter, actions, REST, WebSocket pipeline, voice
make test-e2e    # Playwright: fake mic -> transcript -> reasoning -> actions -> voice
make eval-asr    # WER + latency over the 500-clip accuracy catalog
make lint        # ruff + TypeScript
make build       # dashboard, docs, marketing site
```

Tests never download models and never call a network service. Voice output uses
the deterministic mock engine in tests; the e2e browser stubs `HTMLMediaElement`
so the suite asserts local WAV delivery without an audio device. The e2e run
starts its own core and dashboard and injects a generated WAV as Chromium's
microphone.

## Configuration

Everything has a working default. See [`.env.example`](./.env.example) and
[docs/configuration.md](./docs/docs/configuration.md).

| Variable | Default |
| --- | --- |
| `CTRA_PROFILE` | `balanced` |
| `CTRA_ASR_ENGINE` | `auto` (`faster-whisper`, `sherpa-onnx`, `apple-speech` or `mock`) |
| `CTRA_LLM_ENGINE` | `auto` (`ollama` or `mock`) |
| `CTRA_ASR_MODEL` | `base` (multilingual) |
| `CTRA_ASR_LANGUAGE` | `auto` |
| `CTRA_LLM_MODEL` | `llama3.2:3b` |
| `CTRA_LLM_THINK` | `off` (`off`, `low`, `medium`, `high`) |
| `CTRA_LLM_NUM_CTX` | `4096` |
| `CTRA_TTS_ENGINE` | `auto` (`say`, `piper`, `espeak` or `mock`) |
| `CTRA_TTS_VOICE` | empty (system/language default) |
| `CTRA_TTS_AUTO_SPEAK` | `false` |
| `CTRA_DATA_DIR` | `./data` |
| `CTRA_REASON_DEBOUNCE_MS` | `1500` |
| `CTRA_RECORD_AUDIO` | `true` |

## Status

v0.1 is a working vertical slice, not a production release. It is
single-process, unauthenticated and pre-1.0. The [roadmap](./roadmap) names the
gaps and the order they will be closed.

## License

MIT © 2026 CTRA contributors
