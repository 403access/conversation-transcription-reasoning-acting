---
sidebar_position: 3
title: Configuration
description: Environment variables, session settings, engines and storage.
---

# Configuration

CTRA reads process-wide settings from environment variables at startup, and
per-session overrides through the dashboard or the WebSocket control channel.

## Environment variables

Copy `.env.example` and load it before starting the core:

```bash
set -a; source .env; set +a
make dev-core
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `CTRA_PROFILE` | `balanced` | Default pipeline profile for new sessions |
| `CTRA_DATA_DIR` | `./data` | Directory for `ctra.db`, custom profiles and session recordings |
| `CTRA_ASR_ENGINE` | `auto` | `auto`, `faster-whisper`, `sherpa-onnx`, `apple-speech`, `vosk`, `cohere-transcribe` or `mock` |
| `CTRA_ASR_PREFER` | `auto` | When `CTRA_ASR_ENGINE=auto`, prefer `faster-whisper`, `sherpa-onnx` or `apple-speech` |
| `CTRA_ASR_MODEL` | `base` | Multilingual faster-whisper model; use `small` for better German |
| `CTRA_ASR_LANGUAGE` | `auto` | ISO code (`de`, `en`, …) or `auto` for detection |
| `CTRA_ASR_DEVICE` | `auto` | CTranslate2 backend: `auto`, `cpu`, `cuda` or `mps`; `auto` prefers MPS on Apple Silicon |
| `CTRA_ASR_COMPUTE_TYPE` | `auto` | `auto`, `int8`, `float16`, `float32` or `int8_float16`; `auto` uses float16 on MPS/CUDA and int8 on CPU |
| `CTRA_ASR_NUM_THREADS` | `4` | CPU threads for the sherpa-onnx Parakeet engine |
| `CTRA_ASR_CONCURRENCY` | `1` | Concurrent decodes per pooled model; `1` serialises them |
| `CTRA_ASR_ENSEMBLE` | empty | Comma-separated extra ASR models fused with the primary model via weighted ROVER; empty keeps single-model transcription |
| `CTRA_ASR_ENSEMBLE_TIMEOUT_S` | `30` | Per-candidate timeout in an ensemble utterance |
| `CTRA_VOSK_MODEL_DIR` | `<data>/models/vosk-model-small-en-us-0.15` | Optional Vosk model directory override |
| `CTRA_COHERE_MODEL_DIR` | `<data>/models/sherpa-onnx-cohere-transcribe-14-lang-int8-2026-04-01` | Optional Cohere Transcribe ONNX model directory override |
| `CTRA_MAX_SESSIONS` | `8` | Maximum live sessions; `0` disables the limit |
| `CTRA_MODEL_IDLE_S` | `300` | Unload an idle session and pooled model after this many seconds |
| `CTRA_SHERPA_MODEL_DIR` | `<data>/models/…` | Optional Parakeet model directory override |
| `CTRA_APPLE_ASR_BIN` | `native/ctra-asr/.build/release/ctra-asr` | Optional Apple Speech helper path override |
| `CTRA_LLM_ENGINE` | `auto` | `auto`, `ollama` or `mock` |
| `CTRA_LLM_MODEL` | `llama3.2:3b` | Ollama model tag; newer German/multilingual candidates include `granite4.2:3b`, `qwen3.5:4b`, `gemma4:e4b` and `ministral-3:3b` |
| `CTRA_LLM_NUM_CTX` | `4096` | Ollama KV-cache window; keeps memory bounded |
| `CTRA_LLM_NUM_PREDICT` | `160` | Maximum generated tokens per reasoning pass |
| `CTRA_LLM_KEEP_ALIVE` | `30m` | How long Ollama keeps the model loaded between passes |
| `CTRA_LLM_THINK` | `off` | Thinking mode: `off`, `low`, `medium` or `high`. Off keeps the live loop short; use low/high for review profiles |
| `CTRA_OLLAMA_URL` | `http://127.0.0.1:11434` | Ollama base URL |
| `CTRA_TTS_ENGINE` | `auto` | `auto`, `say`, `piper`, `espeak` or `mock` |
| `CTRA_TTS_PIPER_BIN` | empty | Optional path override for the `piper` binary |
| `CTRA_TTS_PIPER_MODEL_DIR` | `<data>/models/piper` | Directory containing Piper `.onnx` + `.onnx.json` voices |
| `CTRA_TTS_VOICE` | empty | Default local voice name |
| `CTRA_TTS_AUTO_SPEAK` | `false` | New sessions start with spoken reasoning replies |
| `CTRA_TTS_MAX_CHARS` | `600` | Hard cap on characters sent to a synthesizer |
| `CTRA_TTS_CHUNK_CHARS` | `240` | Target size of each streamed speech chunk |
| `CTRA_AUTO_REASON` | `true` | Default auto-reasoning for new sessions |
| `CTRA_REASON_DEBOUNCE_MS` | `1500` | Quiet window before an automatic pass |
| `CTRA_CONTEXT_UTTERANCES` | `8` | Number of recent utterances given to the model |
| `CTRA_VAD_THRESHOLD` | `0.012` | Normalised RMS threshold for speech |
| `CTRA_SILENCE_MS` | `450` | Silence needed to close an utterance |
| `CTRA_MAX_UTTERANCE_MS` | `8000` | Hard cut so latency stays bounded |
| `CTRA_RECORD_AUDIO` | `true` | Persist raw PCM before segmentation for replay and benchmarks |
| `CTRA_RECORDING_MAX_GB` | `2` | Per-session recording budget; recording stops cleanly at the limit |
| `CTRA_RECORDING_MAX_TOTAL_GB` | `0` | Optional global recording budget; `0` keeps files until their session is deleted |
| `CTRA_RECORDING_MAX_AGE_DAYS` | `0` | Optional recording age limit in days; `0` disables age retention |
| `CTRA_CORS_ORIGINS` | empty | Comma-separated extra origins |

`CTRA_ASR_ENGINE=auto` keeps faster-whisper for language-agnostic sessions. On
macOS 27+, a pinned `CTRA_ASR_LANGUAGE` and a built native helper make Apple
Speech the automatic choice; set `CTRA_ASR_PREFER=faster-whisper` to override
that, or `CTRA_ASR_PREFER=apple-speech` to select it even without a language.

Local dev origins (`localhost` / `127.0.0.1` on any port) are always allowed.

## Language defaults

`base` is a multilingual Whisper checkpoint, so German works out of the box
with `CTRA_ASR_LANGUAGE=auto`. Pin the language per session in the dashboard, or
set it globally:

```bash
export CTRA_ASR_MODEL=small
export CTRA_ASR_LANGUAGE=de
```

Reasoning replies follow the session language (or the language detected on the
latest utterance), and action payloads are written in that language. The
dashboard itself switches between English and German from the sidebar. See
[German & multilingual](./german.md) for model recommendations.

## Alternative STT engine: Parakeet

`faster-whisper` remains the default because it is already
installed and covers 99 languages. On CPU-only machines you can add NVIDIA
**Parakeet TDT 0.6B v3** through `sherpa-onnx`:

```bash
uv sync --python 3.12 --project services/core --extra stt-sherpa
make models-sherpa        # ~465 MB download, ~640 MB on disk
```

Then restart the core and choose **STT engine → sherpa-onnx** in a session's
Settings panel, or start the process with:

```bash
export CTRA_ASR_ENGINE=sherpa-onnx
```

Parakeet reads the real audio length instead of Whisper's padded 30 s window,
supports 25 European languages including German, and runs fully on CPU with int8
ONNX. On the M3 development machine it measured roughly **0.03–0.05 RTF** on
4–6 s clips versus **0.12–0.14** for Whisper `base`, with better German output.
Weights are CC-BY-4.0; the runtime is Apache-2.0. The model is optional and is
not vendored into the repository.

## Traditional STT engine: Vosk (opt-in)

Vosk/Kaldi is available as an optional traditional voter for ensemble tests and
English-only sessions. The runtime and model are never downloaded during a live
session:

```bash
uv sync --python 3.12 --project services/core --extra stt-vosk
make models-vosk          # ~41 MB Vosk small English model
export CTRA_ASR_ENGINE=vosk
export CTRA_ASR_LANGUAGE=en
```

The extra pins `vosk>=0.3.44,<0.3.45` because 0.3.45 on PyPI no longer ships a
macOS wheel. The model path defaults to
`<data>/models/vosk-model-small-en-us-0.15` and can be overridden with
`CTRA_VOSK_MODEL_DIR`. Vosk is English-only, debug decode only (no streaming
helper yet), and is not auto-selected; it also appears in the Accuracy catalogue
and as an ensemble candidate when installed. Upstream Vosk is Apache-2.0; check the model pack page for its attribution
terms. On the 500-clip catalog this small English model measured 81.8% WER
(33.5% on the 170 English clips) and failed gate G1, so it is available for
experiments but not recommended in ensemble profiles.

## German viability model: Cohere Transcribe (opt-in)

Cohere Transcribe 14-lang is an optional ONNX model loaded through the existing
`sherpa-onnx` extra:

```bash
uv sync --python 3.12 --project services/core --extra stt-sherpa
make models-cohere        # ~1.6 GB Apache-2.0 int8 ONNX model
export CTRA_ASR_ENGINE=cohere-transcribe
export CTRA_ASR_LANGUAGE=de
```

The model directory defaults to
`<data>/models/sherpa-onnx-cohere-transcribe-14-lang-int8-2026-04-01`
(`CTRA_COHERE_MODEL_DIR` overrides it). On the 253-clip German slice it
measured 7.71% WER standalone and provides the complementary candidate for the
opt-in German realtime ensemble pool reaching **4.94% German WER** (see
[Ensemble transcription](/ensemble)). It is never auto-selected, supports 14
languages, and does not download at runtime.

## Ensemble transcription (opt-in)

Leave `asr_ensemble` empty for the default single-model path. To run additional
candidates in parallel and fuse their transcripts with weighted ROVER, set a
session/profile list or the process default:

```bash
export CTRA_ASR_ENSEMBLE="parakeet-tdt-0.6b-v3,apple-speech,small"
export CTRA_ASR_ENSEMBLE_TIMEOUT_S=30
export CTRA_ASR_MODEL=small
```

Each candidate must be installed locally; unavailable candidates are skipped
with a runtime note. The primary model is `asr_model` (or `asr_engine`'s model)
and stays first for tie-breaking. See [Ensemble transcription](/ensemble) for
measured WER gains, resource costs and the recommendation to use an ensemble
only where the simulation passes gate G0. Clear `asr_ensemble` (or POST
`{"settings": {"asr_ensemble": []}}` / update settings in the dashboard) to
rebuild the session transcriber and release the extra model leases.

## Alternative STT engine: Apple Speech

On macOS 27+ the native `SpeechAnalyzer`/`SpeechTranscriber` stack is available.
Build the helper once:

```bash
make native-build
export CTRA_ASR_ENGINE=apple-speech
export CTRA_ASR_LANGUAGE=en      # or de; Apple has no auto language detection
```

The helper keeps one process alive, runs the system speech model outside CTRA's
Python process and returns final text per segment. On the ten committed fixtures
it measured **16.3% WER, p95 367 ms, RTF 36.2× and 67.8 MB core RSS**, ahead of
Parakeet and Whisper `base`. It is opt-in because it is macOS-only, supports ten
languages and needs a fixed locale. See the
[`native/ctra-asr` README](https://github.com/403access/conversation-transcription-reasoning-acting/tree/main/native/ctra-asr).

## Profiles

Rather than tuning every field per session, create sessions from a
[profile](./profiles.md). A profile supplies the model stack, language and
reasoning cadence; explicit API/dashboard fields override it.

Or set the default for new sessions:

```bash
export CTRA_PROFILE=german-office
```

The runtime keeps engine detection process-wide but honours per-session
overrides, so `capture-only` and `offline-demo` can coexist with real engines.
See [Pipeline profiles](./profiles.md) for the catalog and availability rules.

## Engine selection

`auto` is deliberate about transparency:

1. **ASR** — if `faster_whisper` can be imported, use it. Otherwise use
   `sherpa-onnx` when its package and Parakeet model are installed. Otherwise use
   the mock and add a note to `/api/health`.
2. **LLM** — if Ollama answers `/api/tags` within 1.5 s and at least one model is
   installed, use it. Otherwise use the mock and add a note.
3. **TTS** — prefer macOS `say`, then `espeak-ng`/`espeak`. If neither exists,
   use the deterministic mock voice and add a note.

Forcing `faster-whisper`, `sherpa-onnx`, `ollama` or `say` does not crash when
unavailable; the engine degrades and reports why. Forcing `mock` disables network
probes entirely, which is what tests use. See [Local voice output](./voice.md)
for the scenarios, UI controls and protocol details.

## Session settings

Each session stores its own settings, editable in the dashboard:

| Field | Default | Notes |
| --- | --- | --- |
| `profile` | `balanced` | Profile the session was created from; informational |
| `asr_engine` | `auto` | `auto`, `faster-whisper`, `sherpa-onnx`, `apple-speech`, `vosk`, `cohere-transcribe` or `mock` for this session |
| `asr_model` | from profile | Changing it recreates the ASR engine; Parakeet uses its fixed model id |
| `asr_ensemble` | `[]` | Extra models to run in parallel and fuse with the primary model; changing it rebuilds the transcriber |
| `llm_engine` | `auto` | `auto`, `ollama` or `mock` for this session |
| `reasoning_enabled` | `true` | `false` disables reasoning and actions entirely |
| `reason_every` | `1` | Automatic reasoning cadence in utterances |
| `llm_model` | from profile | Any model pulled into Ollama |
| `llm_think` | `off` | Thinking mode for local Ollama models: `off`, `low`, `medium`, `high` |
| `asr_language` | from process default | `null` means auto-detect |
| `auto_reason` | `true` | Reason after each final utterance |
| `reason_debounce_ms` | `1500` | Cancelled and rescheduled on new speech |
| `context_utterances` | `8` | Older lines fall out of the prompt |
| `speak_replies` | process default | Speak each reasoning reply through a local voice |
| `tts_voice` | process default | Specific OS voice; empty uses the language-matched default |
| `system_prompt` | built-in | Includes the action contract |

Changes are persisted immediately and acknowledged with a `session.settings`
event.

## Storage

SQLite lives at `$CTRA_DATA_DIR/ctra.db` with WAL enabled. Tables:

| Table | Contents |
| --- | --- |
| `sessions` | title, status, JSON settings, timestamps |
| `utterances` | final transcript lines with audio offsets and ASR latency |
| `reasoning` | model replies, engine/model, latency, trigger |
| `actions` | proposed actions, status, execution result |
| `artifacts` | notes and tasks created by actions |
| `benchmarks` | replay results, model list, reference transcript and latency distribution |

Raw session audio is an append-only PCM file under
`$CTRA_DATA_DIR/recordings/<session_id>.pcm` (16 kHz mono int16). It is written
before segmentation, served as a seekable WAV, and deleted with its session. Set
`CTRA_RECORD_AUDIO=false` to keep only transcripts. Deleting a session cascades
to all child rows and removes its recording. `CTRA_RECORDING_MAX_GB` stops a
single recording at a fixed budget (and warns at 80%);
`CTRA_RECORDING_MAX_TOTAL_GB` and `CTRA_RECORDING_MAX_AGE_DAYS` enforce global
retention at startup and when a session closes. Active sessions are never
deleted by retention.

There is no migration framework yet; the schema is created with
`CREATE TABLE IF NOT EXISTS` and is considered pre-1.0.

Custom profiles created in the dashboard are stored separately in
`$CTRA_DATA_DIR/profiles.json`; the file is optional and is read on startup. It
is not part of the SQLite schema and can be backed up or edited as plain JSON.

## Deployment notes

- Run **one** uvicorn worker per database. The hub and session runtimes are
  in-process. Horizontal scaling is a roadmap item.
- Put the dashboard and core behind the same origin, or set `VITE_CORE_URL` at
  build time; the dashboard derives WebSocket URLs from that value.
- The API binds to localhost by default in the dev commands. There is no auth
  layer yet — do not expose it to an untrusted network.
