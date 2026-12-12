# CTRA — Local Hardware Analysis & Report

**Date:** 12 Dec 2026
**Project:** `conversation-transcription-reasoning-acting` (CTRA v0.1)
**Machine analysed:** Apple M3 MacBook Air, 24 GB unified memory, macOS 27.2.1

---

## 1. Bottom line

**Yes — CTRA runs comfortably on this machine.** The CPU, GPU and RAM are all well
above what the project needs, including the optional real models.

Two setup issues need attention, neither of them a hardware limitation:

| Finding | Severity | Fix |
| --- | --- | --- |
| The default Python here is **3.10.4**, and `uv sync --extra stt` **fails on 3.10** (`onnxruntime 1.24.3` has no cp310 wheel). | Blocks real STT | Create the core env with **Python 3.12**: `uv sync --python 3.12 --project services/core --group dev --extra stt` |
| The boot disk is **99% full with only ~16 GB free**. A full real-model setup needs ~4 GB. | Tight but workable | Free 20–30 GB before adding more models or running heavy swap workloads |
| Ollama defaults to a **131,072-token context**, which allocates **17 GB** for `llama3.2:3b`. | Matters on 8/16 GB machines | Send `num_ctx: 4096` (drops to **2.6 GB**) or `8192` (**3.1 GB**) |

With those addressed, the measured result is excellent: **base Whisper transcribes
20.8 s of speech in ~0.6 s (≈33× real time)** and **llama3.2:3b generates ~33
tokens/s on the M3 GPU**.

---

## 2. What the project actually needs

CTRA has two very different footprints: the deterministic mock stack (default,
used by tests/CI) and the real local engines.

### 2.1 Software prerequisites

| Tool | Required | This machine |
| --- | --- | --- |
| Node.js | 22+ | **24.22.1** ✅ |
| npm | 10+ | **11.19.1** ✅ |
| Python | declared 3.10+ | **3.10.4** (real STT needs **3.11+** in practice) ⚠️ |
| [uv](https://docs.astral.sh/uv/) | recent | **0.11.26** ✅ |
| Ollama | optional | **0.40.22**, daemon running ✅ |
| faster-whisper | optional extra | not installed in the project venv yet |
| Browser | mic + localhost | Chromium/Safari/etc. ✅ |

Notes:

- No system FFmpeg is required; faster-whisper ships PyAV.
- The dashboard needs a **secure context** (`localhost`/`127.0.0.1`) for microphone access.
- Playwright e2e needs a Chromium download (~300 MB) on a fresh machine.

### 2.2 Hardware by scenario

| Scenario | CPU | RAM | Free disk | GPU | Realistic minimum |
| --- | --- | --- | --- | --- | --- |
| **Tests / mock demo** (no models) | 2 cores | 4 GB | ~2 GB | none | Any 2016+ laptop |
| **Real STT + 3B LLM** (recommended) | 4 cores | 8 GB min, **16 GB comfortable** | ~4 GB | optional | M1 / modern x86 + AVX2 |
| **Real STT + 3B LLM with Ollama’s default 128K context** | 4+ cores | **24 GB** | ~5 GB | Apple Metal / CUDA | 24 GB unified or 24 GB VRAM |
| **7B–8B model** | 6+ cores | 16–24 GB | ~7 GB | strong preference | 16 GB Apple Silicon |
| **13B+ model** | 8+ cores | 32 GB+ | ~12 GB | discrete GPU preferred | 32 GB+ |

Disk budget for a fresh checkout:

| Item | Size |
| --- | --- |
| Repository + `node_modules` + base Python venv | ~1.6 GB (measured: `node_modules` 606 MB, venv 78 MB) |
| Python `stt` extra (CTranslate2, onnxruntime, tokenizers, PyAV…) | ~0.3–0.5 GB |
| `llama3.2:3b` via Ollama | **1.9 GB** |
| Whisper `tiny.en` / `base` / `small` | ~0.08 / ~0.15 / ~0.48 GB |
| Playwright Chromium (if running e2e) | ~0.3 GB |
| **Full real-model setup, one Whisper model** | **~4 GB** |

Network cost is one-time: ~2.5–3.5 GB of model/dependency downloads.

---

## 3. This machine

| Component | Value |
| --- | --- |
| Model | MacBook Air (Apple M3) |
| OS | macOS 27.2.1 (Darwin 27.2.0, arm64) |
| CPU | Apple M3, **8 cores** (4 performance + 4 efficiency) |
| GPU | Apple M3, **10 cores**, Metal 4 |
| Memory | **24 GB unified** |
| Disk | 926 GB SSD, **~16 GB free (99% used)** ⚠️ |
| Display | 2560×1664 Liquid Retina |

Relevant runtimes already present:

- Node **24.22.1**, npm **11.19.1**
- Python **3.10.4** (pyenv default), plus **3.12.16**, **3.14.4**, **3.15.1** via Homebrew
- uv **0.11.26**
- Ollama **0.40.22** (daemon running, model `llama3.2:3b` now pulled)
- Playwright browser cache **2.3 GB** (pre-existing)

A `make dev` stack was already running during the analysis: core on `:8787`,
Vite dashboard on `:5173`.

---

## 4. Measured results

All measurements were taken on this machine, with the existing dev server left
running unless stated otherwise.

### 4.1 Mock stack (no models)

| Check | Result |
| --- | --- |
| `pytest` | **22 passed** in **1.07 s** |
| Core `/api/health` | `asr=mock`, `llm=mock`, status `ok` |
| Dashboard production build | TypeScript + Vite: **84 ms**, 292 KB JS (91 KB gzip) |
| Core RSS | tens of MB (17–35 MB range observed) |
| Vite dev server RSS | ~89 MB |
| Ollama daemon idle RSS | ~27 MB |

The mock path is genuinely light: a 4 GB machine can run it comfortably.

### 4.2 Whisper STT (faster-whisper, CPU int8, 20.8 s speech)

The test audio was 20.8 s of English TTS, 16 kHz mono. "Cold" includes the first
model download; "warm" is a fresh load from the local cache.

| Model | Disk | Cold first use | Warm load | Transcribe 20.8 s | RTF* | Peak RSS |
| --- | --- | --- | --- | --- | --- | --- |
| `tiny.en` | ~75 MB | 13.5 s | 0.31 s | **0.34 s** | **0.016** | 432 MB |
| `base` | ~145 MB | 15.9 s | 0.43 s | **0.70 s** | **0.034** | 600 MB |
| `small` | ~484 MB | 37.2 s | 2.69 s | **3.09 s** | **0.148** | 519 MB |

\* RTF = processing time ÷ audio duration; lower is better, < 1 is faster than real time.
Base re-runs settled at **0.60–0.64 s, RTF 0.029–0.031, ~497 MB**.

**Apple GPU (MPS) comparison, `base`:**

| Device / compute | Transcribe 20.8 s | RTF | Peak RSS |
| --- | --- | --- | --- |
| `auto` / `int8` (what CTRA uses) | 0.61–0.64 s | 0.029–0.031 | ~497 MB |
| `cpu` / `int8` | 0.60–0.71 s | 0.029–0.034 | ~497 MB |
| `mps` / `float16` (experimental) | **0.47–0.56 s** | **0.023–0.027** | **~279 MB** |

CTranslate2 logs that an experimental MPS backend is available. CTRA’s
`device="auto"` behaves like CPU here; MPS requires an explicit opt-in and is
~15–25% faster with about half the RAM on this short clip.

**Verdict:** even `small` is ~7× faster than real time on this CPU. STT is not a
bottleneck.

### 4.3 Ollama LLM (`llama3.2:3b`, Q4)

Measured through the exact streaming payload CTRA uses (`/api/chat`, 331-token
prompt, 80-word answer limit):

| Metric | Cold (first load) | Warm |
| --- | --- | --- |
| Model load | 21.9 s | 0.28 s |
| Time to first token | 27.6 s | **1.04 s** |
| Total for 63 tokens | 27.6 s | **2.99 s** |
| Generation speed | 25.5 tok/s | **33.3 tok/s** |
| Prompt processing | 91 tok/s | **7,473 tok/s** |
| Processor | 100% GPU (Metal) | 100% GPU |

**Context-window memory (same model):**

| `num_ctx` | Ollama-reported size | Speed |
| --- | --- | --- |
| **131,072** (Ollama default here) | **17 GB** | 33.3 tok/s |
| 8,192 | 3.1 GB | 28.7 tok/s |
| 4,096 | **2.6 GB** | 30.4 tok/s |

This is the single biggest hardware gotcha in the project: CTRA does not send
`num_ctx`, so Ollama may allocate a 17 GB context for a 2 GB model. On a 24 GB
machine that still fits; on 8–16 GB it will offload or swap. Bounding the context
costs little throughput and cuts memory by ~14 GB.

### 4.4 Full real pipeline through CTRA

A separate core was started on `:8799` with `asr=faster-whisper/base` and
`llm=ollama/llama3.2:3b`, then the 22 s WAV was streamed over the real
`/ws/{session}` endpoint at 100 ms/frame, exactly like the browser does.

| Observation | Result |
| --- | --- |
| Health detection | `asr=faster-whisper/base`, `llm=ollama/llama3.2:3b`, no fallback notes |
| Utterances produced | 2 (the 15 s force-cut, then the remainder) |
| ASR latency | **1,213 ms** for 15.0 s audio; **830 ms** for 5.5 s audio |
| Reasoning latency | **2,606 ms** for one pass |
| Action layer | One `task.create` proposed and executed, but rejected (empty payload) |
| Wall clock | 26.8 s total, including 22 s of real-time audio streaming |

Everything worked: VAD → Whisper → transcript → Ollama streaming → action
validation → SQLite. The rejected action is a model-quality issue (llama3.2:3b
emitted an empty payload), not a hardware failure.

**Estimated live memory during a real session:** ~18 GB with Ollama’s default
context (17 GB model + 0.5 GB Whisper + Node/browser/core), or ~4 GB with
`num_ctx=4096`. Both fit in 24 GB; the first leaves little headroom.

---

## 5. Does it run here? Scorecard

| Dimension | Verdict | Evidence |
| --- | --- | --- |
| **CPU** | ✅ Excellent | `base` STT 29–34× real time; `small` still 7× real time |
| **GPU** | ✅ Excellent | Ollama uses 100% Metal GPU, 33 tok/s; MPS STT works |
| **RAM** | ✅ Ample (24 GB) | Full real pipeline fits; 17 GB context still fits |
| **Disk** | ⚠️ Tight | Only ~16 GB free, 99% used; setup needs ~4 GB |
| **Software** | ⚠️ One fix | Python 3.10 breaks `--extra stt`; 3.12 is installed and works |
| **Network** | ✅ Fine | 1.9 GB model pulled in 90 s (~21 MB/s) |
| **Overall** | ✅ **Runs well, with setup fixes** | Real end-to-end pipeline verified |

---

## 6. Issues found

### 6.1 Python 3.10 cannot install the real STT extra (repo bug)

Reproduced:

```text
$ uv sync --project services/core --group dev --extra stt --dry-run
error: Distribution `onnxruntime==1.24.3` can't be installed because it doesn't
have a source distribution or wheel for the current platform
hint: You're using CPython 3.10 (`cp310`), but `onnxruntime` (v1.24.3) only has
wheels with the following Python implementation tags: `cp311`, `cp312`, `cp313`, `cp314`
```

`services/core/uv.lock` pins `onnxruntime 1.24.3` for `python_full_version < '3.11'`,
but that release has no cp310 wheel. `uv sync --python 3.12 … --extra stt` resolves
`onnxruntime 1.32.0` successfully.

**Suggested fix (one of):**

1. Raise `requires-python` to `>=3.11` in `services/core/pyproject.toml`, or
2. Pin `onnxruntime<1.24` for Python 3.10, or
3. Document `uv sync --python 3.12 …` as the supported install command.

### 6.2 Ollama’s default context is unbounded for this app

CTRA’s `OllamaReasoner` sends `options: {temperature, num_predict}` without
`num_ctx`. On Ollama 0.40.22 this loaded a **131,072-token / 17 GB** context for a
3B model. Add a configurable `num_ctx` (default 4096 or 8192). This is a
portability fix for 8–16 GB machines and reduces memory pressure here too.

### 6.3 Disk headroom

The machine has **16 GB free on a 926 GB disk (99% used)**. The project itself is
only ~1.6 GB, but models, caches and macOS swap all compete for the same space.
Free 20–30 GB before installing multiple models or running sustained real-model
sessions.

### 6.4 E2E conflicts with a running dev server

`make test-e2e` failed while `make dev` was running because Vite 8 holds a
per-project command lock and the e2e config starts a second Vite on `:4173`.
Stop `make dev` before running Playwright, or reuse the existing `:5173` server.

### 6.5 Minor wording in health notes

When Ollama is running with **no models pulled**, `/api/health` says
`"Ollama is not running"`. The daemon was in fact running; `list_models()` simply
returned an empty list. The note should say “no models available”.

---

## 7. Recommendations

1. **Use Python 3.12 for the core environment.** It is already installed at
   `/opt/homebrew/bin/python3.12`; no download needed.
2. **Bound the Ollama context** (`num_ctx: 4096`) and expose it via
   `CTRA_OLLAMA_NUM_CTX`. Memory drops from 17 GB to 2.6 GB with ~30 tok/s.
3. **Keep `base` as the default Whisper model** here: ~0.6 s for a 20 s
   utterance, 500 MB RSS. Use `tiny.en` only if latency is critical; `small` if
   accuracy matters and 3 s per utterance is acceptable.
4. **Optionally enable MPS for STT** on Apple Silicon
   (`device="mps", compute_type="float16"`): ~20% faster and half the RAM in this
   test, but CTranslate2 labels it experimental — keep the CPU fallback.
5. **Free disk space.** Target at least 20–30 GB free before adding 7B models.
6. **Stop `make dev` before `make test-e2e`.** The e2e setup is otherwise
   deterministic and offline.
7. **For an 8 GB machine:** `tiny.en` + `num_ctx=2048/4096`, or run mock
   reasoning. For 16 GB: `base` + `num_ctx=4096` is comfortable.
8. **Improve action reliability** (optional): llama3.2:3b produced an empty
   `task.create` payload on the test transcript; a stricter prompt or a larger
   model (e.g. 7B on this hardware) would help.

---

## 8. Reproduction

Commands used for the measurements above:

```bash
# Mock stack
uv run --project services/core pytest -q          # 22 passed, 1.07 s
npm run build --workspace @ctra/dashboard         # 84 ms, 292 KB bundle
curl http://127.0.0.1:8787/api/health

# Real models
ollama pull llama3.2:3b                            # 1.9 GB, 90 s
uv sync --project services/core --group dev --extra stt --python 3.12
CTRA_ASR_ENGINE=faster-whisper CTRA_ASR_MODEL=base \
CTRA_LLM_ENGINE=ollama CTRA_LLM_MODEL=llama3.2:3b \
uv run --project services/core uvicorn ctra.main:app --port 8799

# STT timing (20.8 s WAV, CPU int8)
#   tiny.en 0.34 s · base 0.70 s · small 3.09 s
# LLM timing (331-token CTRA prompt)
#   warm TTFT 1.04 s · 33.3 tok/s · 2.99 s for 63 tokens

# Full real pipeline over the WebSocket: 2 utterances, 1.2 s / 0.8 s ASR,
# 2.6 s reasoning, 26.8 s wall clock including 22 s real-time audio.
```

Temporary benchmark assets (throwaway Python 3.12 venv, WAV, scripts) live under
`/private/var/folders/q1/drdd6kwj19z0l36drkth_y940000gn/T/ctra-bench/` and can be
deleted. The pulled Ollama model and Whisper cache are reusable and were kept.

---

## 9. Final answer

**Hardware to set up CTRA locally**

- **Mocks/tests only:** any 4 GB, 2-core machine, ~2 GB disk. No GPU.
- **Real local models:** a 4-core machine with **16 GB RAM** and **~4 GB free
  disk** is comfortable; **8 GB** works with `tiny.en` and a bounded Ollama
  context. A GPU is optional but makes the LLM much faster.

**Does it run on this hardware?**

**Yes.** Apple M3 / 24 GB / 10-core GPU handles the complete real pipeline with
ease — roughly **33× real-time transcription** and **33 tokens/s** from
`llama3.2:3b`. The only real constraints on this specific machine are:

1. install the Python environment with **3.12** instead of the default 3.10, and
2. free some **disk space** (16 GB free is enough for this project but tight).

Fixing those makes this a very comfortable development and demo machine for CTRA.
