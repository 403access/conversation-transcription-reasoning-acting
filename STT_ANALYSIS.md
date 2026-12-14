# CTRA — Speech-to-Text Options Analysis

**Date:** 12 Dec 2026
**Scope:** Alternatives to the current transcription stack (`faster-whisper` + CTranslate2 + `mock`)
**Question:** Are there other ways of doing STT than what we have implemented?

> **Update (14 Dec 2026):** see [`MODEL_OPTIONS_ANALYSIS.md`](./MODEL_OPTIONS_ANALYSIS.md)
> §8 and the docs page [`docs/docs/model-options.md`](./docs/docs/model-options.md)
> for newer 2026 STT arrivals (Qwen3-ASR, Cohere Transcribe, Granite Speech 5.0,
> Moonshine v2 streaming, Nemotron 3.5 streaming/transcribe) and benchmark notes.
>
> **Implementation update (13 Dec 2026):** the recommended second engine,
> Parakeet TDT 0.6B v3 through `sherpa-onnx`, is now implemented and selectable
> per session. `faster-whisper` remains the `auto` default. See
> [`docs/docs/configuration.md`](docs/docs/configuration.md#alternative-stt-engine-parakeet)
> for install and selection. The measurements and trade-offs below are the
> analysis that drove the change.

---

## 1. Bottom line

**Yes — but the first useful change is not a new runtime. It is a different model,
and then one non-Whisper engine for German.**

The current adapter is good: local, lazy-loaded, thread-safe, degrades cleanly and
already records latency per utterance. What is weak is the *model policy* and one
property of Whisper itself:

| Finding | Evidence | Consequence |
| --- | --- | --- |
| Whisper always processes a padded 30 s window | Measured locally: a 1 s clip costs ~844 ms, a 14 s clip ~1,105 ms — 14× the audio for 1.3× the time | Segment-level transcription pays a large fixed cost; short utterances feel slow |
| `base` is poor at German | Measured 24.4 % WER on clean German TTS; `small` 19.5 %; `large-v3-turbo` 2.4 %; `large-v3` 0 % | The documented German scenario currently ships the weakest useful model |
| CPU speed is not the main problem | `base` does 14–18 s of audio in 0.76–0.96 s (RTF ≈ 0.05) on this M3 | A different Whisper runtime (whisper.cpp, MLX) buys little here |
| Bigger Whisper on CPU is too slow for the live loop | `small` RTF 0.21–0.27 (≈3.8 s per clip), `large-v3-turbo` RTF ≈ 1.0, `large-v3` RTF ≈ 1.5 | Accuracy for German cannot be bought with a bigger Whisper model in the live path |
| A non-Whisper model fits the segment shape better | Parakeet TDT v3 reads actual audio length, 600 M params, 25 European languages incl. German, int8 ONNX, CC-BY-4.0 | Best candidate for a second engine: German-capable, no 30 s padding, and faster than Whisper `small`/`turbo` on CPU |

**Recommendation in one line:** keep `faster-whisper` as the default runtime, fix
the model catalogue first (`large-v3-turbo` for quality, stop calling `small`
"German"), then add **NVIDIA Parakeet TDT 0.6B v3 through sherpa-onnx** as the
first real alternative engine and measure it on German. Treat native streaming
(Moonshine v2 / Nemotron) as the next step after partial transcripts (TRA-4), and
cloud STT as an explicit, off-by-default tier.

---

## 2. What is implemented today (the baseline to beat)

### 2.1 Mechanism

| Layer | Implementation |
| --- | --- |
| Engines | `faster-whisper` (CTranslate2) and `mock` |
| Detection | `auto` probes `faster_whisper` by import (`engines.py:69-86`) |
| Adapter | `services/core/src/ctra/asr/faster_whisper.py` — lazy load in a thread, CPU retry on GPU failure |
| Decoding | `beam_size=1`, `vad_filter=False`, `condition_on_previous_text=False` |
| Segmentation | Energy VAD in `audio/segmenter.py`; each closed segment is transcribed independently |
| Models offered | `tiny`, `base`, `small`, `medium`, `large-v3`, `tiny.en`, `base.en` (`resources.py:63`) |
| Languages | `None` (auto), `en`, `de`, `fr`, `es`, `it`, `nl`, `pl` (`resources.py:64`) |
| Runtime switch | Per-session `asr_engine` / `asr_model` / `asr_language` (`schemas.py:33-35`) |
| Failure path | `runtime.py:397-410` emits `asr.status` with `degraded: true`, falls back to mock |
| Measurement | Per-utterance `latency_ms` stored in SQLite; recorded audio re-benchmarked in `benchmark.py` |
| Packaging | Optional extra `stt = ["faster-whisper>=1.1.0"]` (`services/core/pyproject.toml:18`); Docker installs `--extra stt` |

Relevant files:

- `services/core/src/ctra/asr/base.py` — `Transcriber` protocol, `Transcript`
- `services/core/src/ctra/asr/faster_whisper.py` — the only real adapter
- `services/core/src/ctra/asr/mock.py` — deterministic EN/DE phrase cycle
- `services/core/src/ctra/engines.py:69-86,164-165` — detection and factory
- `services/core/src/ctra/runtime.py:100-110,623-645` — engine selection and ASR loop
- `services/core/src/ctra/benchmark.py:120-123` — benchmark factory (Whisper-only today)
- `services/core/src/ctra/resources.py:63,309-341,523-548` — model catalogue and footprints
- `services/core/src/ctra/schemas.py:33,104,157` — engine literals
- `services/core/Dockerfile` — `uv sync --extra stt`, `libgomp1`

### 2.2 Measured baseline on this machine

Apple M3 MacBook Air, 24 GB, macOS 27.2.1. `faster-whisper 1.2.1`, CTranslate2
4.9.2, CPU int8, `beam_size=1`, `vad_filter=False`,
`condition_on_previous_text=False`. Audio: 16 kHz mono WAV generated with macOS
`say` (Samantha English, 14.1 s; Anna German, 18.1 s). WER is word-level
Levenshtein against the known text.

| Model | Download | EN latency | EN RTF | EN WER | DE latency | DE RTF | DE WER |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `base` (today's default) | ~145 MB | 0.76 s | 0.054 | 2.2 % | 0.96 s | 0.053 | **24.4 %** |
| `small` (today's German profile) | ~484 MB | 3.83 s | 0.272 | 2.2 % | 3.87 s | 0.214 | **19.5 %** |
| `large-v3-turbo` | ~1.5 GB | 16.4 s | 1.17 | 2.2 % | 18.4 s | 1.02 | **2.4 %** |
| `large-v3` | ~3.1 GB | 21.3 s | 1.51 | 2.2 % | 27.6 s | 1.53 | **0 %** |

**How to read this.** One clean TTS clip is not a benchmark, and German TTS is
easier than a real microphone, so the absolute German numbers are optimistic. The
*relative* picture is consistent and matches the known behaviour of Whisper's
smaller checkpoints: English saturates early, German does not. `small` is not a
credible German default, and `large-v3-turbo` is accurate but far too slow for the
live loop on CPU. The table is a reason to measure properly (TRA-3), not a
substitute for it.

The fixed-window effect, measured on the same `base` model and English clip:

| Audio length | 1 s | 2 s | 3 s | 5 s | 7 s | 10 s | 14 s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Latency | 844 ms | 788 ms | 807 ms | 830 ms | 893 ms | 971 ms | 1,105 ms |

A one-second utterance costs ~76 % of a fourteen-second one. That is Whisper's
30 s encoder window, not CTRA overhead: the segmenter is cheap and the adapter
already batches nothing. It also explains why `tiny`/`base` are the only live
Whisper sizes on a laptop, and why a model that reads audio at its real length is
structurally attractive for CTRA's closed-segment pipeline.

### 2.3 Honest assessment

**Strengths.** The adapter is small and well-factored; the protocol is the right
seam; degradation is visible; per-utterance latency is already recorded; the
benchmark harness can replay recorded audio through several checkpoints with WER
and p50/p95; the mock path keeps CI offline. There is very little to fix in the
*shape* of the code.

**Weaknesses.**

1. **Model policy is stale.** `large-v3-turbo` is not in the catalogue even though
   faster-whisper 1.2.1 loads it. `medium` is offered even though it is slower
   than `small` without fixing German, and `small` carries the German profile.
2. **German accuracy is not gated.** The dashboard only warns about English-only
   checkpoints (`*.en`); it does not warn that `base`/`small` are weak in German.
3. **Whisper's fixed window fights the segmenter.** Short turns pay for 30 s.
4. **One engine.** `benchmark.py:120-123` and `runtime.py:100-110` both test the
   literal string `"faster-whisper"`, so a third engine cannot be added without
   refactoring the factory first.
5. **No confidence / hallucination guard.** `no_speech_prob`, `avg_logprob` and
   compression ratio are discarded; silence can become text (TRA-5).
6. **Resources are Whisper-only.** `resources.py` hard-codes Hugging Face
   `models--Systran--faster-whisper-*` paths, so the planner and the “installed”
   badge cannot describe a second engine.
7. **Dashboard copy is hard-coded.** `i18n.tsx` and `flowContent.ts` say
   "faster-whisper" in several places even when the engine is `mock`.

---

## 3. Constraints any alternative must satisfy

These come from the repo's own decisions (`docs/docs/adr/0001-local-first.md`, the
README, the test strategy) and from `HARDWARE_ANALYSIS.md`:

1. **Local by default.** Audio is the most sensitive payload in the system; no
   silent outbound calls.
2. **Offline, deterministic tests.** No model download and no audio device in
   CI. Every engine needs a mock/stub path.
3. **CPU-only must work.** The stated target is 8–16 GB without a discrete GPU.
4. **Small base install.** Base deps are FastAPI, uvicorn, Pydantic, numpy,
   httpx. PyTorch in the base image is a ~2 GB regression.
5. **Cross-platform.** macOS for dev, Linux/Docker for deploy, Windows is a
   nice-to-have. Apple-only runtimes are a secondary path, not the default.
6. **German is first-class.** `docs/docs/german.md` and the `german-office`
   profile make this a documented scenario.
7. **Protocol compatibility.** `utterance.final` carries `text`, `language`,
   `latency_ms`; the dashboard, e2e suite, replay and benchmark all depend on it.
   A streaming engine must fit that contract or version a new one.
8. **MIT-compatible licensing.** The project is MIT. Apache-2.0 and CC-BY-4.0
   weights are workable with attribution; GPL/NC needs care.
9. **Segment-shaped input.** CTRA transcribes closed segments, not an endless
   microphone stream. A model that handles 2–20 s clips efficiently is a better
   fit than one tuned for 30 s padded batches.

---

## 4. Family A — better use of Whisper (same weights, different model or runtime)

The cheapest family: no new architecture, no new protocol, mostly catalogue and
runtime changes.

### 4.1 Model choices inside faster-whisper

| Checkpoint | Params | Languages | Download | CPU behaviour here | Fit |
| --- | ---: | --- | ---: | --- | --- |
| `tiny` / `tiny.en` | 39 M | 99 / EN | ~75 MB | ~0.3 s for a long clip | Demos, very slow CPUs |
| `base` | 74 M | 99 | ~145 MB | 0.76–0.96 s; excellent EN, weak DE | Current default |
| `small` | 244 M | 99 | ~484 MB | 3.8 s; still weak DE | Not a German answer |
| `medium` | 769 M | 99 | ~1.5 GB | Slower than `small`, not worth it on CPU | Drop from the default list |
| **`large-v3-turbo`** | **809 M** | **99** | **~1.5 GB** | **RTF ≈ 1.0; DE WER 2.4 %** | **Quality-review / assist profiles** |
| `large-v3` | 1.55 B | 99 | ~3.1 GB | RTF ≈ 1.5 | Batch only, GPU or review |
| **`distil-large-v3.5`** | 756 M | **EN only** | ~1.5 GB | Whisper-compatible; better EN WER (verify CTranslate2 conversion first) | English quality profile only |

`large-v3-turbo` is the highest-value drop-in: it is a supported faster-whisper
model id, needs no new dependency, and turns German from 24 % into 2 % WER. It is
not a live-path default on CPU, but it is exactly what the `quality-review` /
`gemma-quality` profiles should use, and it can be offered in the dashboard with
the measured RTF shown.

**Model policy recommendation**

- Keep `base` for the live English default on CPU.
- Add `large-v3-turbo` and `distil-large-v3.5` to `ASR_MODEL_CHOICES`,
  `WHISPER_FOOTPRINTS` and the dashboard catalogue.
- Stop presenting `small` as the German upgrade; either point `german-office` at
  Parakeet (Family B) or label it explicitly as "better than base, still slow and
  error-prone on CPU".
- Add a dashboard hint with measured RTF, not just disk size.

### 4.2 Different runtimes for the same Whisper weights

| Runtime | Platform | What it buys | What it costs | Verdict |
| --- | --- | --- | --- | --- |
| **faster-whisper** (today) | CPU everywhere, CUDA | CTranslate2 int8, simple Python API, already integrated | No Metal path; fixed 30 s window | Keep |
| **whisper.cpp** | CPU + Metal/CoreML, Linux, Windows | Metal on Apple Silicon, Core ML/ANE, GGUF quantisation, small binary, server mode | Native binary or `pywhispercpp` binding; another install path; same WER | Optional Apple/Linux runtime, not the default |
| **mlx-whisper** | Apple Silicon only | MLX GPU path, competitive with Core ML on some shapes | macOS-only, Python/MLX stack; no Linux/Docker | Not a cross-platform answer |
| **WhisperKit** | Apple platforms (Swift) | Core ML/ANE, streaming API, polished app integration | Swift package, Apple-only, not a Python core | Wrong layer for CTRA's FastAPI core |
| **WhisperX** | Python on faster-whisper | VAD, alignment, diarization | Extra PyTorch/alignment stack; batch-oriented | Useful as a *pipeline reference*, not a live engine |
| **insanely-fast-whisper** | GPU/MPS, batched | High batch throughput | Batch/offline, PyTorch | Benchmark tool only |

**Why not switch runtimes now.** On this M3, faster-whisper already does `base` at
RTF ≈ 0.05, and the bottleneck is the model, not CTranslate2. whisper.cpp + Metal
would improve GPU/ANE efficiency and battery, but it would not fix German and it
would add a native dependency to the slim Docker image. Revisit only if the
project targets Apple Silicon as a first-class deployment or needs to escape
Whisper's 30 s padding (which whisper.cpp does not fix either).

**What is worth copying from whisper.cpp/mlx-whisper regardless:** their
short-clip behaviour is better because they do not pad every input to 30 s in the
same way. That is a model-architecture difference (Whisper vs transducer), not a
runtime tweak, and it leads directly to Family B.

---

## 5. Family B — non-Whisper local models (where the real choice is)

These are different architectures, not different wrappers. Most can sit behind
the existing `Transcriber` protocol.

### 5.1 CPU-first, ONNX, no PyTorch (best architectural fit)

| Engine / model | Params | Languages | Streaming | Size | License | Fit for CTRA |
| --- | ---: | --- | --- | ---: | --- | --- |
| **Parakeet TDT 0.6B v3** (NVIDIA) | 600 M | **25 European incl. German**, auto-detect | Chunked, not native | ~640–680 MB int8 ONNX | **CC-BY-4.0** (weights), Apache-2.0 runtime via sherpa-onnx | **Best first alternative.** Reads real audio length, punctuation + casing, ~18–36× RT on desktop CPU, no GPU, German included |
| **Moonshine v2** (Moonshine AI) | 123 M / 245 M | EN + 8 streaming languages incl. **German** (Aug 2026) | **Native**, 38–269 ms delay | tens–low hundreds of MB | **MIT** (new streaming models) | Best low-latency path; adopt after partial transcripts land |
| **Nemotron Speech Streaming 0.6B** (NVIDIA) | 600 M | **English only** | **Native**, 80 ms–1.12 s chunks | ~650 MB int8 | MIT / NVIDIA Open Model License (verify) | Great English streaming engine; not a German answer |
| **SenseVoice / Zipformer** (FunASR, sherpa-onnx) | 30–250 M | ZH/EN/JA/KO/YUE (no German) | Streaming Zipformer variants | 30–250 MB | Apache-2.0 / model-specific | Useful only for an East-Asian profile; not German |
| **Vosk** | 40–50 M | many small models | **Native** | 40–50 MB | Apache-2.0 | Wake-word / commands, not meeting transcripts; accuracy is a step down |

**Why Parakeet TDT v3 is the strongest first addition.** It is the only option
that is simultaneously:

- CPU-fast (int8 ONNX, no PyTorch, no CUDA);
- German-capable and language-detecting across 25 European languages;
- shaped like CTRA's workload (transcribes the audio you give it, not a padded
  30 s window);
- deployable as an optional extra (`sherpa-onnx` wheels for macOS arm64, Linux
  x86_64/aarch64) and as a separate optional model download;
- licensed for commercial use with attribution (CC-BY-4.0 weights, Apache-2.0
  runtime).

The reports put it at ~18–36× real time on desktop CPUs for long audio and ~30×
on an i7-12700KF in int8, versus ~7.6× for faster-whisper `small`. Short clips
are bounded by decode overhead (the sherpa-onnx page reports ~1.25 s for a 3.8 s
clip on an unnamed CPU, ≈3×), so the gain is largest on longer turns. Either way
it avoids Whisper's fixed 30 s cost and is dramatically faster than
`large-v3-turbo` while being far more accurate than `base`/`small` in German.

**Caveats.** Language coverage is narrower than Whisper (25 vs 99), so Whisper
must remain the long-tail fallback. The sherpa-onnx model package is ~650 MB and
needs a download step, which matters on the current 16 GB-free disk. Hotword
support for Parakeet is limited (see sherpa-onnx issue #2541), so keyterm
prompting is weaker than Whisper's `initial_prompt`. Benchmark German before
making it the default.

### 5.2 Accuracy-first, GPU-class

| Model | Params | Languages | License | Why it is not the default |
| --- | ---: | --- | --- | --- |
| **Qwen3-ASR 1.7B** (Alibaba, Jan 2026) | 1.7 B | 30 + 22 dialects incl. German | Apache-2.0 | ~4 GB VRAM; streaming is vLLM-centric; PyTorch/Transformers in the base install is a regression |
| **Qwen3-ASR 0.6B** | 0.6 B | same | Apache-2.0 | More CPU-plausible, but still a PyTorch/ONNX sidecar; only worth it as an optional `stt-quality` profile |
| **Canary-Qwen 2.5B** (NVIDIA) | 2.5 B | English | CC-BY-4.0 | Top English WER, but English-only and NeMo/GPU |
| **Parakeet Unified EN 0.6B** | 600 M | English | OpenMDW | Best English accuracy at 600 M, but no German |
| **Granite Speech** (IBM) | ~2 B | multilingual | Apache-2.0 | Strong English/European accuracy; heavier serving stack |
| **Kyutai STT** | ~1 B | EN/FR | CC-BY-4.0 | True streaming, but GPU or Apple Silicon; no German |
| **Mistral Voxtral Mini 4B Realtime** | 4 B | multilingual | Apache-2.0 | Excellent streaming, but 4 B and GPU-class; wrong install weight |
| **LFM3-Audio-2B / Qwen3-Omni / Moshi** | 2–7 B | varies | varies | Already tracked as unified models (TRA-9); they replace the whole loop, not just STT |

**Verdict:** keep these behind an explicit profile (`quality-review`, `gpu`), never
behind `auto`. Qwen3-ASR is the most interesting *multilingual* quality candidate
because it is Apache-2.0 and covers German, but it does not solve the CPU-only
constraint. Parakeet Unified EN is the best "maximum English accuracy" option if a
GPU profile ever exists.

### 5.3 What is *not* a good fit, despite the marketing

- **Vosk** is excellent for always-on wake words and command grammars, but its
  small Kaldi-era models are not competitive for free-form meeting transcripts.
- **SenseVoice** covers Chinese, English, Japanese, Korean and Cantonese well; it
  has no German, so it cannot be the German upgrade.
- **Whisper on GPU via MPS** is tempting on this M3, but CTRA's own Docker target
  is CPU and the MPS path is still experimental in CTranslate2. Do not make it the
  default without a measured win and a clear fallback.
- **Distil-Whisper** is a Whisper drop-in, not an alternative family; it is
  English-only and belongs in the catalogue, not in the engine list.

---

## 6. Family C — architecture, not engines

Several changes matter more than the model name and are cheaper to ship.

1. **Partial transcripts (TRA-4).** Decode a growing buffer every ~800 ms and emit
   `utterance.partial`; replace with the final on close. This is the biggest
   perceived-latency win and works with any engine. It also unlocks native
   streaming models later.
2. **A confidence / hallucination guard (TRA-5).** faster-whisper exposes
   `no_speech_prob`, `avg_logprob` and compression ratio. Drop low-confidence,
   repeated-token, punctuation-only and empty results *before* they reach the
   reasoner. A wrong transcript that triggers a task is worse than a dropped one.
3. **Upgrade the VAD.** The energy segmenter is deterministic and testable, but it
   is the weakest link on real microphones. Silero VAD (available through
   sherpa-onnx) or a small ONNX VAD would cut false segments, reduce
   hallucinations and make the fixed-cost curve less painful. Keep the energy VAD
   as the mock/test path.
4. **Language-aware model selection.** The dashboard already knows the session
   language. Use it to pick a model: German → Parakeet or turbo; English live →
   base/turbo; long-tail → Whisper. Right now the user has to know this.
5. **Hotwords / keyterm prompting.** faster-whisper supports `initial_prompt` and
   `hotwords`. Names, project terms and German compounds are exactly where WER
   hurts the action layer. Parakeet's hotword support is weaker; benchmark both.
6. **Diarization (TRA-6).** sherpa-onnx ships speaker diarization; pyannote is the
   accuracy reference but adds PyTorch. Decide per-utterance vs session-wide and
   keep it optional.
7. **Model manager (TRA-7).** A `ctra models list|pull|remove` CLI, a cache
   location, download progress and a pre-flight disk check. This becomes more
   important with a second engine and ~650 MB ONNX packages.
8. **Batched benchmark only.** faster-whisper's batched pipeline is a throughput
   feature for replay/benchmark, not for the live loop. Do not let it complicate
   the runtime.
9. **Punctuation and casing.** Whisper and Parakeet both emit punctuation/casing
   natively; do not add a separate punctuation model unless a specific engine
   lacks it. German capitalisation is worth a dedicated fixture.

---

## 7. Family D — hosted cloud STT

Only viable as an explicit, per-session opt-in. Unlike cloud TTS, this sends the
**audio itself** off the machine, which is a stronger privacy break than sending
reply text.

| Provider / model | Strength | Reported streaming WER / latency | Languages | ~Price / hour |
| --- | --- | --- | --- | ---: |
| **AssemblyAI STT 3.7 Realtime** | Lowest WER on several 2026 voice-agent boards | 1.4–4.5 % WER; ~95 ms final | 99 (18 in realtime tier) | $0.30–0.45 |
| **ElevenLabs Scribe v3 Live** | Fastest final transcript; broad languages | ~2.8 % WER; ~82 ms final | 90+ | $0.22 + keyterms |
| **Deepgram Nova-3 / Flux** | Mature streaming, code-switching, diarization | ~6.8 % streaming median; ~70–120 ms | ~100 | $0.26–0.46 |
| **OpenAI `gpt-live-transcribe`** | Tight LLM integration | ~9.6 % vendor / 3.9 % AA; ~812 ms final | many | ~$1.02 |
| **Google Cloud STT V2** | Enterprise controls, 125+ languages | vendor-dependent | 125+ | ~$0.96 |
| **Azure / AWS Transcribe** | Cloud-contract integration | vendor-dependent | 100+ | ~$1.00–1.44 |
| **Mistral Voxtral** | Open weights / self-host option | sub-200 ms configurable | multilingual | varies |

**What it buys:** the best accuracy and turn-taking with zero model management.
**What it costs:** the local-first promise, a network dependency, per-minute
billing, and a new class of failure (auth, quota, outage). OpenAI is also
deprecating `whisper-1`, `gpt-4o-transcribe` and `gpt-4o-mini-transcribe` on
26 Feb 2027, so any integration should target `gpt-transcribe` /
`gpt-live-transcribe`, not the old names.

**If it is ever added:** separate provider key config, a per-session "cloud STT"
toggle off by default, a visible badge, a redaction/retention note, and an audit
log entry. Never an `auto` fallback, and never the default for a session that
also uses local reasoning.

---

## 8. Fit matrix

Scored against CTRA's constraints (5 = best).

| Option | Local | Offline tests | German | CPU-only | Install weight | Accuracy | Latency | Streaming | License | Overall |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `faster-whisper base` (today) | 5 | 5 | 2 | 5 | 5 | 3 | 5 | 1 | 5 | **3.9** |
| `faster-whisper small` | 5 | 5 | 3 | 4 | 4 | 3 | 3 | 1 | 5 | **3.6** |
| **`large-v3-turbo`** | 5 | 5 | **5** | 3 | 3 | 5 | 2 | 1 | 5 | **3.9** |
| `large-v3` | 5 | 5 | 5 | 2 | 2 | 5 | 1 | 1 | 5 | **3.3** |
| whisper.cpp (+ Metal/CoreML) | 5 | 4 | 2 | 5 | 4 | 3 | 5 | 2 | 5 | **3.7** |
| mlx-whisper | 5 | 4 | 2 | 3 | 4 | 3 | 4 | 2 | 5 | **3.4** |
| **Parakeet TDT v3 (sherpa-onnx)** | 5 | 4 | **5** | **5** | 4 | **5** | **5** | 3 | 4 (CC-BY) | **4.6** |
| Moonshine v2 | 5 | 4 | 4 | 5 | 5 | 4 | 5 | **5** | 5 | **4.6** |
| Nemotron Streaming EN | 5 | 4 | 1 | 5 | 4 | 5 | 5 | 5 | 4 | **3.9** |
| Qwen3-ASR 0.6B | 5 | 3 | 4 | 3 | 3 | 4 | 4 | 4 | 5 | **3.9** |
| Qwen3-ASR 1.7B | 5 | 3 | 5 | 1 | 2 | 5 | 4 | 4 | 5 | **3.6** |
| SenseVoice | 5 | 4 | 1 | 5 | 5 | 3 | 5 | 4 | 4 | **3.5** |
| Vosk | 5 | 5 | 2 | 5 | 5 | 2 | 5 | 5 | 5 | **3.6** |
| Canary-Qwen 2.5B | 5 | 3 | 1 | 1 | 1 | 5 | 3 | 2 | 4 | **2.8** |
| Cloud (AssemblyAI etc.) | 1 | 1 | 5 | 5 | 5 | 5 | 5 | 5 | 4 | **3.6** |
| LFM3-Audio / Moshi | 5 | 2 | 3 | 2 | 1 | 4 | 4 | 5 | 4 | **3.1** |

"German 2" for `base` reflects the measured 24 % WER, not the existence of a
German tokenizer. "Streaming 1" means one decode per closed utterance.

---

## 9. Recommendation

### Do now (small, no new dependency)

1. **Add `large-v3-turbo` and `distil-large-v3.5` to the model catalogue.**
   `ASR_MODEL_CHOICES` (`resources.py:63`), `WHISPER_FOOTPRINTS`
   (`resources.py:50-61`), `api.py:177` and the dashboard model picker. Use
   `large-v3-turbo` for `quality-review` / `gemma-quality`; keep `distil` for an
   English-quality option. Show measured RTF next to disk size.
2. **Fix the German story without new code.** Either move `german-office` to
   Parakeet (after step 5) or label `small` honestly and point the profile at
   `large-v3-turbo` in the assist pipeline. Update the `.en` warning in
   `engines.py:111-115` to also mention that `base`/`small` are weak in German.
3. **Ship the confidence guard (TRA-5).** Use `no_speech_prob`, `avg_logprob`,
   compression ratio, repeated-token and punctuation-only filters before the
   reasoner. This is the highest-value correctness change and needs no engine.
4. **Measure before choosing.** Curate the TRA-3 fixtures (clean, accented, noisy;
   EN + DE), run them through `make eval-asr` / the existing benchmark harness,
   and publish p50/p95 + WER per model. The numbers above are one clip; they are
   enough to justify the experiment, not to set a default.
5. **Refactor the engine seam before adding a third engine.** Today
   `runtime.py:100-110` and `benchmark.py:121` test the literal
   `"faster-whisper"`. Introduce `make_transcriber(engine, model)` and a
   `transcriber_for(engine, model)` helper so `auto`, `faster-whisper`, `sherpa`
   and `mock` are uniform.

### Do next (the real alternative)

6. **Add Parakeet TDT 0.6B v3 via sherpa-onnx as an optional engine.**
   - New extra: `stt-sherpa = ["sherpa-onnx>=1.12"]` (keep the base install
     unchanged).
   - New adapter: `services/core/src/ctra/asr/sherpa.py` implementing
     `Transcriber` with `OfflineRecognizer.from_transducer(...,
     model_type="nemo_transducer")`, int8 encoder/decoder/joiner + `tokens.txt`,
     `num_threads` from the settings, and `engine="sherpa-onnx"`,
     `model="parakeet-tdt-0.6b-v3"`.
   - Model files under `<CTRA_DATA_DIR>/models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8`
     (or `CTRA_ASR_MODEL_DIR`); download only on explicit `make models-sherpa`,
     never in tests.
   - Detection in `engines.py`: `sherpa_onnx` importable **and** the model
     directory present; otherwise fall back with a clear note.
   - Update the engine literals in `schemas.py:33,104,157`, the `SessionSettings`
     validator, `resources.py` (engine-aware footprint / installed check), and
     the dashboard i18n/flow copy.
   - Benchmark the same recorded audio through `faster-whisper` and `sherpa`, and
     gate the default switch on German + English WER and p95 latency.
   - Respect CC-BY-4.0: attribution in `docs/`, the model card link in the UI,
     and a note in `NOTICE`/README. Do not vendor the weights into the MIT tree.
7. **Add a German + English fixture pair to the benchmark** and record the
   Parakeet vs `base`/`small`/`turbo` table in `docs/`. This is the data that
   decides the default, not the vendor claims.
8. **Add Silero VAD as an optional pre-segmenter**, keeping the energy VAD as the
   deterministic test path. Measure false segments and hallucinations.

### Do later (streaming and higher tiers)

9. **Partial transcripts (TRA-4)** with a streaming-native model. Moonshine v2
   (MIT, CPU, German streaming) is the best fit; Nemotron Streaming is the best
   English option. This needs a versioned protocol event, not just an engine swap.
10. **Optional GPU/quality profile**: Qwen3-ASR 1.7B (Apache-2.0, German) or
    Parakeet Unified EN for English. Never `auto`.
11. **Diarization (TRA-6)** through sherpa-onnx or pyannote; decide the speaker
    schema before the model.
12. **Re-evaluate TRA-9** (LFM3-Audio / unified models) only after partial
    transcripts and the Parakeet comparison produce numbers.

### Explicitly do not

- Put PyTorch, NeMo or a 3 GB model in the base install.
- Replace faster-whisper as the default without a measured German + English win
  on the TRA-3 fixtures.
- Adopt whisper.cpp/mlx-whisper just for speed on this machine; `base` is already
  RTF ≈ 0.05 and the bottleneck is model accuracy.
- Make any cloud provider an `auto` fallback, or send audio anywhere without a
  per-session, off-by-default opt-in.
- Call a model "German" because it tokenises German; gate it on measured WER.
- Vendor non-commercial weights (legacy Moonshine non-English models, NC
  Whisper derivatives) into the MIT tree.

---

## 10. Risks and open questions

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Parakeet weights are CC-BY-4.0 | Attribution obligation in a MIT repo | Document the license and model card; keep the weights as an optional download, not vendored |
| `sherpa-onnx` native wheels | Docker/macOS/Windows compatibility; image size | Optional extra; test on the CI matrix; keep `faster-whisper` as fallback |
| ~650 MB model download | Disk pressure (16 GB free here) | Explicit `make models-sherpa`, pre-flight free-space check, `ctra models` manager |
| Whisper's 30 s window | Short utterances feel slow | Measure; use Parakeet/Moonshine for the live path; do not try to fix it with a runtime swap |
| German WER on real microphones | Actions fire on wrong text | TRA-3 German fixtures, confidence guard, benchmark before defaulting |
| Engine string literals in runtime/benchmark | A third engine is silently ignored | Refactor the factory first (step 5) |
| Resources page is Whisper-only | Planner reports wrong disk/RAM/installed state | Engine-aware `estimate_stack` and `catalog_payload` |
| Dashboard copy hard-codes faster-whisper | Misleading UI when another engine runs | Replace with the active `asr.engine` / `asr.model` from the snapshot |
| Cloud STT temptation | Audio leaves the machine | Off-by-default per-session toggle, visible badge, audit entry |
| Streaming protocol change | Dashboard/e2e/replay regressions | Version the event; keep `utterance.final` as the compatibility path |

**Open decisions for the maintainer:**

1. Is German accuracy a hard gate for the *default* engine, or is a measured
   "English default, German profile" split acceptable?
2. Is a ~650 MB optional ONNX model acceptable for the recommended install on an
   8–16 GB / small-disk machine?
3. Is CC-BY-4.0 (attribution) acceptable for model weights, or must everything be
   MIT/Apache-2.0?
4. Does the live path need partial transcripts before a streaming-native engine,
   or is closed-utterance latency acceptable for v0.1?
5. Should the engine be chosen per machine (Apple vs Linux vs Docker), or should
   one engine be the documented default everywhere?

---

## 11. Implementation sketch for the Parakeet adapter

If step 6 is approved, the smallest coherent change set is:

| Area | Change |
| --- | --- |
| Packaging | `pyproject.toml`: optional `stt-sherpa` extra; Docker `--extra stt` stays, add a build arg for `stt-sherpa` |
| Adapter | `asr/sherpa.py`: `SherpaTranscriber`, lazy `OfflineRecognizer`, `transcribe()` builds a stream, accepts 16 kHz float32, returns `Transcript(text, language)`; `close()` drops the recognizer |
| Detection | `engines.py`: `_module_available("sherpa_onnx")` + model dir check; `auto` order `faster-whisper` → `sherpa-onnx` → `mock`, or prefer `sherpa` when a German session is requested and the model exists |
| Factory | `make_transcriber(engine, model)`; update `runtime.py:100-110`, `benchmark.py:120-123` |
| Schema | `schemas.py:33,104,157`: add `"sherpa-onnx"` to the `Literal` |
| Config | `config.py`: `CTRA_ASR_MODEL_DIR`, optional `CTRA_ASR_NUM_THREADS`; `.env.example` |
| Resources | `resources.py`: engine-aware footprint, installed check, catalogue entry; `estimate_stack` must not call `whisper_footprint` for a non-Whisper engine |
| API | `api.py:177` and the profile-creation requirements (`api.py:448-453`) |
| Dashboard | Model picker, engine badge, i18n/flow copy, resources page |
| Docs | `docs/docs/configuration.md`, `docs/docs/voice.md` (or a new `docs/docs/stt.md`), `docs/docs/docker.md`, `roadmap/02-transcription.md` |
| Tests | `test_mock_engines.py` style fake `sherpa_onnx` module; detection/fallback tests; benchmark factory test; no model download |
| Benchmark | `benchmark.py` result already carries `engine`; add a per-engine comparison to the dashboard report |

The key design rule: **the adapter owns the model, the factory owns the choice,
and the protocol stays `pcm → Transcript`**. Nothing above `Transcriber` should
know whether the text came from Whisper, Parakeet or a mock.

---

## 12. Sources

- Implementation: this repository (`services/core/src/ctra/asr`, `engines.py`,
  `runtime.py`, `benchmark.py`, `resources.py`, `schemas.py`), `HARDWARE_ANALYSIS.md`,
  `docs/docs/configuration.md`, `roadmap/02-transcription.md`.
- Local measurements: this machine (M3, 24 GB, macOS 27.2.1), faster-whisper
  1.2.1 / CTranslate2 4.9.2, CPU int8, 16 kHz `say` fixtures; single-clip results,
  not a statistically meaningful WER benchmark.
- Whisper and faster-whisper: OpenAI Whisper repository and model cards;
  `SYSTRAN/faster-whisper` README (CPU int8 throughput, `small` ≈ 7.6× real
  time on i7-12700K); `large-v3-turbo` (809 M, MIT, 99 languages).
- Parakeet TDT 0.6B v3: NVIDIA model card (`nvidia/parakeet-tdt-0.6b-v3`, 600 M,
  25 European languages, CC-BY-4.0); sherpa-onnx
  `sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8` model package; community benchmark
  ~30× real time on i7-12700KF int8; sherpa-onnx docs (Apache-2.0 runtime).
- Moonshine: `moonshine-ai/moonshine` (MIT code; MIT streaming models incl.
  German added Aug 2026; 38–269 ms reported delay; ONNX CPU).
- Nemotron Speech Streaming: `nvidia/nemotron-speech-streaming-en-0.6b` (600 M,
  English, 80 ms–1.12 s chunks; license listed as MIT / NVIDIA Open Model
  License; sherpa-onnx runtime).
- Qwen3-ASR: `Qwen/Qwen3-ASR-1.7B` and `-0.6B` model cards and technical report
  (Jan 2026; 30 languages + 22 dialects incl. German; Apache-2.0; streaming via
  vLLM; 1.7 B ≈ 4 GB VRAM).
- SenseVoice / FunASR and sherpa-onnx: k2-fsa sherpa-onnx documentation (streaming
  Zipformer, SenseVoice, offline transducers, speaker diarization).
- Vosk: Alphacephei Vosk models and license (Apache-2.0).
- Canary-Qwen 2.5B, Parakeet Unified EN, Granite Speech, Kyutai STT, Mistral
  Voxtral: 2026 open-ASR roundups and vendor model cards; Open ASR Leaderboard
  WER/RTFx figures.
- Whisper runtimes: `ggml-org/whisper.cpp` (Metal/CoreML, MIT);
  `ml-explore/mlx-examples` whisper (Apple MLX); Argmax WhisperKit (Core ML/ANE,
  ICML 2025 paper); Apple Silicon runtime comparisons (whisper.cpp vs MLX vs
  WhisperKit vs faster-whisper).
- Cloud: AssemblyAI, Deepgram, ElevenLabs, OpenAI, Google, Azure, AWS, Soniox and
  Mistral pricing/model pages as of Nov–Dec 2026; 2026 streaming-ASR comparisons
  (Coval / Artificial Analysis); OpenAI deprecation notice for `whisper-1` and
  `gpt-4o-transcribe` (shutdown 26 Feb 2027).
- Unified models: `LiquidAI/LFM3-Audio-2B`, Qwen3-Omni, Moshi; `roadmap/02-transcription.md`
  TRA-9.
