---
sidebar_position: 7
title: Docker
description: Run the whole CTRA stack isolated with Docker Compose, including models and volumes.
---

# Docker

The Compose stack runs the same code as `make dev`, but with no host Python,
Node or model files:

| Service | Image | Purpose |
| --- | --- | --- |
| `core` | `services/core/Dockerfile` | FastAPI, segmenter, faster-whisper, espeak-ng, SQLite |
| `dashboard` | `apps/dashboard/Dockerfile` | nginx serving the Vite build and proxying `/api` + `/ws` |

```bash
docker compose up --build
# dashboard: http://127.0.0.1:8090
# core API:  http://127.0.0.1:8787
```

Both ports bind to loopback only. CTRA v0.1 has no authentication, so do not
publish it on a network interface.

## What happens on first start

1. The core image installs `faster-whisper` from the `stt` extra at build time.
2. The first utterance downloads the `base` Whisper model (~150 MB) into the
   `whisper-models` volume. Later starts reuse it.
3. Engine detection probes `CTRA_OLLAMA_URL`. By default that is
   `http://host.docker.internal:11434`, i.e. an Ollama running on your host.
   Docker Desktop and OrbStack provide that name; on plain Linux the
   `host-gateway` mapping in the Compose file provides it too.
4. Voice detection finds `espeak-ng`, which is installed in the core image, so
   containers can synthesize real local speech. `CTRA_TTS_ENGINE=auto` therefore
   resolves to `espeak`; force `mock` for a tone-only deterministic demo. Voice
   settings are passed through from `.env` (`CTRA_TTS_*`). See
   [Local voice output](./voice.md).

5. The image installs the `stt` extra only. Parakeet through sherpa-onnx is not
   baked into the default image; build a custom image with the `stt-sherpa`
   extra and download the model into `/data/models` if you need that engine in
   Docker. The native `make models-sherpa` flow is the supported path on a
   workstation.

Check what actually served the session:

```bash
curl -s http://127.0.0.1:8787/api/health | jq .engines
```

`mock: false` means real inference. If Ollama is unreachable the core still
starts; it degrades to the mock reasoner and the dashboard labels it.

## Fully self-contained mode

```bash
docker compose -f docker-compose.yml -f docker-compose.ollama.yml up --build
```

The overlay adds an `ollama` service, keeps its models in the `ollama-models`
volume, and runs a one-shot `ollama-pull` job. The core waits for that job to
finish (`service_completed_successfully`), so engine detection never races a
half-ready server. First run costs roughly 1.5 GB for the image plus 2 GB for
`llama3.2:3b`.

Change the model with `CTRA_LLM_MODEL=qwen2.5:7b`; change the pinned Ollama image
with `CTRA_OLLAMA_IMAGE`.

## Configuration

Copy `.env.example` to `.env` and Compose will interpolate it. These values
differ inside Docker:

| Variable | Default in Docker | Why |
| --- | --- | --- |
| `CTRA_HTTP_PORT` | `8090` | Dashboard port on the host |
| `CTRA_CORE_PORT` | `8787` | Core port on the host |
| `CTRA_DOCKER_OLLAMA_URL` | `http://host.docker.internal:11434` | URL **inside** the container. `127.0.0.1` in `.env` refers to the container itself, so it is deliberately not reused. |

Everything else (`CTRA_PROFILE`, `CTRA_ASR_MODEL`, `CTRA_ASR_LANGUAGE`,
`CTRA_LLM_MODEL`, `CTRA_TTS_ENGINE`, `CTRA_TTS_VOICE`, `CTRA_TTS_AUTO_SPEAK`,
`CTRA_TTS_MAX_CHARS`, `CTRA_REASON_DEBOUNCE_MS`, VAD settings) is passed through
unchanged. Set `CTRA_ASR_ENGINE=mock` for a fast deterministic demo without
model downloads. The image bundles `espeak-ng`, so the default
`CTRA_TTS_ENGINE=auto` resolves to real local speech; set it to `mock` only for a
deterministic, tone-only demo. `CTRA_PROFILE` selects the default profile for new
sessions; see [Pipeline profiles](./profiles.md).

## Data and cleanup

| Volume | Contents |
| --- | --- |
| `ctra-data` | `ctra.db` — sessions, utterances, reasoning, actions, artifacts, benchmarks |
| `ctra-data/recordings` | Append-only 16 kHz mono PCM per session for replay and benchmarks |
| `whisper-models` | Hugging Face cache (`HF_HOME=/models/hf`) |
| `ollama-models` | Ollama weights (overlay only) |

```bash
make docker-down     # stop containers, keep volumes
make docker-reset    # stop and delete all volumes
```

The transcript and raw recording are persisted. The recording is served as a
seekable WAV by `/api/sessions/{id}/audio`; set `CTRA_RECORD_AUDIO=false` if a
deployment must keep only transcripts.

## Verifying a running stack

The pytest suite imports the app directly and the Playwright suite starts its own
servers, so neither exercises the containers. Use the streaming smoke client
instead: it sends a 16 kHz mono WAV in 100 ms chunks, exactly like the
AudioWorklet, and waits for `utterance.final` and `reasoning.final`.

```bash
say -o /tmp/ctra-test.wav --data-format=LEI16@16000 \
  "The quarterly budget review moved to Friday. Please prepare the summary notes."

uv run --project services/core python e2e/scripts/stream_wav.py \
  --url http://127.0.0.1:8090 --wav /tmp/ctra-test.wav
```

Expected output is the transcript and a reasoning summary; the exit code is
non-zero if no transcript arrives.

## Troubleshooting

**`Bind for 0.0.0.0:8090 failed: port is already allocated`** — another service
owns the port. Pick another: `CTRA_HTTP_PORT=8091 docker compose up -d`.

**`llm: mock` in `/api/health`** — Ollama is not reachable from the container.
Confirm `curl http://127.0.0.1:11434/api/tags` works on the host, or switch to
the overlay so Ollama runs next to the core.

**No microphone in the browser** — you are probably on a LAN IP or a proxy that
is not `localhost`. `getUserMedia` needs a secure context; use
`http://127.0.0.1:8090`.

**Slow first transcript** — the model weights download on the first utterance and
the decode runs on CPU. On Apple Silicon the arm64 image runs natively; `base`
needs roughly 1–2 s per utterance on an M-series chip. Use `CTRA_ASR_MODEL=tiny`
for demos, `small` for better German.

**`tts: mock` in `/api/health`** — check that the image was rebuilt after the
TTS change (`docker compose build --no-cache core`) and that
`CTRA_TTS_ENGINE` is not explicitly set to `mock`. The image bundles
`espeak-ng`; `docker compose exec core which espeak-ng` should print a path.
