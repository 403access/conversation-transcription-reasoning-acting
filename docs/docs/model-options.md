---
sidebar_position: 9
title: Model options & alternatives
description: Dec 2026 research on local and optional models beyond CTRA's current defaults — reasoning, embeddings, VAD, diarization, STT and TTS.
---

# Model options & alternatives (Dec 2026)

This page summarises what other models CTRA could use besides the ones it
ships today, with practical suggestions by hardware tier. The full research
report, methodology, benchmark caveats and sources are in:

- [`MODEL_OPTIONS_ANALYSIS.md`](https://github.com/403access/conversation-transcription-reasoning-acting/blob/main/MODEL_OPTIONS_ANALYSIS.md)
- [`STT_ANALYSIS.md`](https://github.com/403access/conversation-transcription-reasoning-acting/blob/main/STT_ANALYSIS.md)
- [`TTS_ANALYSIS.md`](https://github.com/403access/conversation-transcription-reasoning-acting/blob/main/TTS_ANALYSIS.md)
- [`OPENCODE_GO_ANALYSIS.md`](https://github.com/403access/conversation-transcription-reasoning-acting/blob/main/OPENCODE_GO_ANALYSIS.md)

:::info Local-first rule
Everything below keeps CTRA's default path local. Hosted/cloud models are listed
only as explicit, per-session, off-by-default options. New engines are always
optional extras with a mock/offline-test path; never an `auto` fallback.
:::

## What CTRA uses today

| Slot | Current engines and models |
| --- | --- |
| **STT** | `faster-whisper` (`tiny`, `base`, `small`, `medium`, `large-v3`, `large-v3-turbo`, `tiny.en`, `base.en`), Parakeet TDT 0.6B v3 via `sherpa-onnx`, Apple SpeechAnalyzer on macOS 27+, mock |
| **Reasoning** | Ollama streaming + mock. Default `llama3.2:3b`; profiles also use `gemma3:4b`, `qwen2.5:7b`, `gemma3:12b`; resource catalogue lists `llama3.2:1b`, `phi4-mini`, `gemma4:e4b-it-qat`, `mistral:7b` |
| **TTS** | macOS `say`, Linux `espeak-ng`/`espeak`, mock |
| **VAD** | Energy RMS segmenter |
| **Embeddings / rerankers / diarization** | None yet |

The biggest gap is the **reasoning catalogue**: its defaults date from
2024–2025, while December 2026 has stronger permissive models in the same size
class. STT/TTS already have optional engines and dedicated analyses; the
sections below refresh those landscapes and add the missing supporting slots.

## Quick picks by scenario

| Scenario | Reasoning candidate | Why |
| --- | --- | --- |
| **Default live loop (16 GB+)** | `qwen3.5:4b` or `granite4.2:3b` | 4B/3B class, Apache 2.0, 256K/128K context, tools/thinking, multilingual incl. German. `granite4.2:3b` is only 2.2 GB. |
| **8 GB / low latency** | `qwen3.5:2b` | 2.7–3.1 GB download, 256K context, Apache 2.0, 201 languages; lighter than Gemma 4 E2B (4.6–7.5 GB). |
| **German office** | `granite4.2:3b` or `ministral-3:3b` | IBM Granite 4.2 explicitly lists German (12 languages); Ministral 3 explicitly lists German, 256K, tools/JSON, Apache 2.0. |
| **Gemma preference** | `gemma4:e4b` | Gemma 4 is Apache 2.0, 128K, native system role, function calling, thinking, audio *input*; heavier download (6.6–9.5 GB). |
| **Quality/review (assist)** | `qwen3.5:9b`, `granite4.2:8b`, `gemma4:12b`, `ministral-3:8b`/`14b` | Higher quality without going to workstation sizes; use on-demand/assist mode. |
| **Workstation / GPU** | `gpt-oss:20b`, `gemma4:26b`/`31b`, `qwen3.5:27b`, `qwen3.8:27b` | 14–21 GB downloads; 24 GB+ unified memory / GPU. |
| **Tiny router experiment** | `functiongemma:270m` | Tool-calling specialist (301 MB), not a dialogue model; only for routing/action-type experiments. |
| **macOS 27 free fallback idea** | Apple Foundation Models (`fm`) | System AFM 3 Core 3B / Core Advanced 20B sparse, 8K context, local OpenAI-style server; macOS-only, tool calling not exposed via `fm serve`, quality varies. Optional engine idea, not default. |

Example pulls:

```bash
ollama pull qwen3.5:4b
ollama pull granite4.2:3b
ollama pull gemma4:e4b
ollama pull ministral-3:3b
ollama pull qwen3.5:9b
```

:::warning Measure before changing defaults
Vendor benchmarks do not test CTRA's actual task: ≤ 80-word live commentary plus
a fenced JSON `note.add`/`task.create` block, in German and English, at
`num_ctx=4096` and `num_predict=160`. Use REA-7 reasoning evals first; switch
defaults only on a measured win in JSON validity, action precision/recall,
groundedness, German quality, TTFT and peak RSS.
:::

## Reasoning models in detail

### Current generation (recommended shortlist)

| Ollama tag | Params | Download | Context | Licence | German | Notes |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `qwen3.5:0.8b` | 0.8 B | 1.2–1.3 GB | 256K | Apache 2.0 | 201 languages/dialects | Vision, tools, thinking; edge/fallback. |
| `qwen3.5:2b` | 2 B | 2.7–3.1 GB | 256K | Apache 2.0 | 201 languages/dialects | Best small-model option for 8 GB. |
| `granite4.2:3b` | 3 B | 2.2 GB | 128K | Apache 2.0 | **Official** (12 langs) | Tool use, structured JSON, thinking modes. |
| `qwen3.5:4b` | 4 B | 3.3–4.0 GB | 256K | Apache 2.0 | 201 languages/dialects | Strong all-round live default candidate. |
| `ministral-3:3b` | 3 B + 0.4 B vision | 3.0 GB | 256K | Apache 2.0 | **Official** | Vision, native tools/JSON, system prompt adherence. |
| `gemma4:e4b` | 4.5 B effective (8 B w/ embeddings) | 6.6–9.5 GB | 128K | Apache 2.0 | 140+ trained / 35+ supported | Text/image/audio input, native tools, thinking. |
| `granite4.2:8b` | 8 B | 5.3 GB | 128K | Apache 2.0 | Official | Review/assist tier. |
| `qwen3.5:9b` | 9 B | 6.6–7.6 GB | 256K | Apache 2.0 | 201 languages/dialects | Review/assist tier. |
| `ministral-3:8b` | 8 B + vision | 6.0 GB | 256K | Apache 2.0 | Official | Review/assist tier. |
| `gemma4:12b` | 12 B | 7.7–8.0 GB | 256K | Apache 2.0 | 140+ languages | Review/assist; benchmark speed on CPU/Mac. |
| `ministral-3:14b` | 14 B + vision | 9.1 GB | 256K | Apache 2.0 | Official | Review/assist on 24 GB. |
| `gpt-oss:20b` | 21 B MoE, 3.6 B active | 14 GB | 128K | Apache 2.0 + policy | Not explicitly listed; test | Reasoning, tools, configurable effort; 16 GB+ target. |
| `qwen3.5:27b` | 27 B | 17–20 GB | 256K | Apache 2.0 | 201 languages/dialects | Workstation tier. |
| `gemma4:26b` | 25.2 B MoE, 3.8 B active | 16–19 GB | 256K | Apache 2.0 | 140+ languages | Workstation tier; all weights resident. |
| `gemma4:31b` | 30.7 B dense | 19–20 GB | 256K | Apache 2.0 | 140+ languages | Top local Gemma quality; 24 GB+. |
| `qwen3.8:27b` | 27 B | ~21.5 GB planning VRAM @4-bit/8K | 262K→1M | Apache 2.0 (27B) | 201 languages/dialects | Aug 2026 upper-tier option. |

### Older tags currently in the catalogue

| Tag | Assessment |
| --- | --- |
| `llama3.2:3b` | Still a good low-resource baseline; 2024-era and weaker than 2026 peers in German/tooling. Keep as fallback/benchmark. |
| `llama3.2:1b` | Ultra-light; `qwen3.5:0.8b/2b` are modern alternatives when Apache 2.0 matters. |
| `gemma3:4b` / `gemma3:12b` | Gemma Terms (not OSI); superseded by Gemma 4 (Apache 2.0). |
| `qwen2.5:7b` | Apache 2.0 and usable, but superseded by Qwen3.5/Granite 4.2. |
| `phi4-mini` | MIT, but the Phi-4 family is explicitly not intended for multilingual use; not a German candidate. |
| `mistral:7b` | Legacy Mistral 7B v0.3; replaced by Ministral 3. |

### Things to avoid / handle carefully

- **Thinking modes in the live loop.** `qwen3.5`, `gemma4`, `granite4.2` and
  `gpt-oss` can emit reasoning tokens. CTRA caps output at 160 tokens and asks
  for ≤ 80 words; thinking can eat the budget and leak `<think>` tags into the
  prose. Disable thinking for realtime, add explicit `off/low/high` controls for
  assist/review, and make `OllamaReasoner` ignore `message.thinking` and strip
  thought blocks before streaming/parsing.
- **Huge default contexts.** Always keep `CTRA_LLM_NUM_CTX=4096` (or 2048/8192
  deliberately). Ollama's uncapped default previously allocated ~17 GB for a 3B
  model.
- **Licence traps.** Teuken-7B v0.6 is CC BY-NC (v0.4 is Apache 2.0); Llama 4
  multimodal has an EU-specific restriction; Phi-4 is not multilingual;
  non-commercial weights should not enter the MIT default.
- **`gemma4:e4b-it-qat` vs `gemma4:e4b`.** The QAT build is in
  `LLM_FOOTPRINTS`; compare it explicitly with the plain tag and label the
  quantization in the picker.
- **Tiny specialist models.** `functiongemma:270m` is a function-calling base
  for fine-tuning (BFCL Simple 61.6), not a general reasoner.

### Memory and profile suggestions

| Machine | Live reasoning | Review/assist | Notes |
| --- | --- | --- | --- |
| 8 GB CPU-only | `qwen3.5:2b` (or `granite4.2:3b` if it fits) | — | `num_ctx=2048–4096`, thinking off |
| 16 GB laptop | `qwen3.5:4b` or `granite4.2:3b` after eval | `granite4.2:8b` / `qwen3.5:9b` on demand | 4K context comfortable |
| 24 GB Apple M3 | `qwen3.5:4b` / `granite4.2:3b`; `gemma4:e4b` candidate | `qwen3.5:9b`, `granite4.2:8b`, `gemma4:12b`, `ministral-3:8b/14b`, optional `gpt-oss:20b` | Current dev machine |
| 32 GB+ GPU/workstation | `qwen3.5:9b` / `gemma4:12b` / `gpt-oss:20b` | `gemma4:26b/31b`, `qwen3.5:27b`, `qwen3.8:27b` | Server/GPU class; not default |

Suggested profile mapping **after eval gating** (choose by measured winner):

- `balanced`: `qwen3.5:4b` or `granite4.2:3b` (keep `llama3.2:3b` fallback)
- `low-latency`: `qwen3.5:2b`
- `german-office`: Parakeet/Apple Speech/`large-v3-turbo` + `granite4.2:3b` or `ministral-3:3b`
- `gemma-local`: `gemma4:e4b`
- `quality-review`: `large-v3-turbo`/Parakeet + `qwen3.5:9b` or `granite4.2:8b`
- `gemma-quality`: `large-v3-turbo` + `gemma4:12b`
- `offline-demo` / `capture-only`: unchanged (mock / no LLM)

## Supporting models CTRA does not have yet

### Embeddings and rerankers

If you add semantic search over past sessions or retrieval for a rolling
summary, make the embedder local by default.

| Model | Params / dim / context | Licence | German retrieval | Fit |
| --- | --- | --- | --- | --- |
| **Qwen3-Embedding-0.6B** | 0.6 B / 1024 (MRL) / 32K | Apache 2.0 | MIRACL de 54.21 | **Recommended default**: 639 MB in Ollama, CPU-capable, 100+ languages |
| **Qwen3-Embedding-4B** | 4 B / 2560 / 32K | Apache 2.0 | **MIRACL de 62.98** | Best German retrieval; GPU/profile tier (~8 GB FP16) |
| **Qwen3-Embedding-8B** | 7.6 B / 4096 / 32K | Apache 2.0 | 61.92 | Top overall MMTEB (70.58); heavier (~15 GB FP16) |
| **EmbeddingGemma 2** | 740 M total (270 M text + vision/audio encoders) / 768 / 8K | **Apache 2.0** | not listed | Good small Apache option; multimodal text/image/audio vectors |
| **Granite Embedding 311M R2** | 311 M / 768 / 32K | Apache 2.0 | 50.97 | Tiny, long context |
| **BGE-M3** | 568 M / 1024 / 8K | MIT | 57.59 | Dense + sparse + multi-vector from one model; good hybrid search |
| **multilingual-e5-large-instruct** | 560 M / 1024 / 512 | MIT | 43.37 | Only 512 tokens and weaker German retrieval; legacy |
| Jina embeddings v3/v4/v5 | varies | **CC BY-NC / research** | high | Avoid for MIT default without a commercial licence |

Notes: Qwen3-Embedding wants an English task instruction on the query side
(`Instruct: … Query: …`); omitting it can cost 1–5% retrieval quality. Store
model id, revision, dimension and instruction convention with every vector and
re-embed on change. `EmbeddingGemma-300m` (older, Gemma Terms) has only a 2K
context.

Optional reranker: **Qwen3-Reranker-0.6B** (Apache 2.0, 32K context, 100+
languages, MTEB-R 65.80 / MMTEB-R 66.36) or **Qwen3-Reranker-4B** (stronger,
GPU profile). Add one only if retrieval evals show precision problems.

### VAD and diarization

- **Silero VAD** — MIT, ~2 MB ONNX, < 1 ms per 30 ms CPU chunk, works on CPU and
  is the lowest-risk upgrade to CTRA's energy VAD. Keep energy VAD as the
  deterministic test/mock path. Check sherpa-onnx support for v6 (issue #2748);
  v5 ONNX works today. TEN VAD and sherpa-onnx VAD are alternatives.
- **pyannote Community-1** — best open diarization accuracy baseline
  (pyannote.audio 4.0, code MIT, weights CC BY-4.0; 17.0% DER AMI-IHM, 19.9%
  AMI-SDM, 20.2% DIHARD 3 fully automatic; no speaker cap; GPU). Optional
  post-session pass; heavy PyTorch dependency.
- **NVIDIA Sortformer** — end-to-end/streaming v2, max 4 speakers, mostly
  English training; GPU/NeMo only.
- **sherpa-onnx diarization** — CPU/ONNX clustering pipeline; lighter fit, but
  verify German accuracy and model licences.
- **DiariZen** — strong open benchmark results, but weights are CC BY-NC;
  avoid for the MIT default.

Decide the transcript speaker schema before adding diarization; run it after
the session, not in the live default loop.

## STT refresh (beyond `STT_ANALYSIS.md`)

Current defaults (faster-whisper, Parakeet TDT v3 via sherpa-onnx, Apple Speech
on macOS 27+) remain sound. Dec 2026 candidates worth benchmarking:

| Model | Licence | German | Notes |
| --- | --- | --- | --- |
| **Qwen3-ASR 0.6B / 1.7B** | Apache 2.0 | 30 langs + 22 dialects incl. German, auto-detect | 0.6B runs via sherpa-onnx int8 (≥ 1.12.34) with hotword lists; EN WER 6.99% (0.6B), 6.14% (1.7B). Best next CPU candidate. |
| **Cohere Transcribe 2B** | Apache 2.0 | 14 langs; German **3.10% WER** | Offline; needs explicit language, no timestamps/speakers, VAD recommended; sherpa-onnx int8. |
| **Granite Speech 5.0 2B / 470M** | Apache 2.0 | EN/FR/DE/ES/PT/JA (2B); 470M covers 7 languages | Keyword biasing up to 2,000 terms; Q8_0 GGUF, mlx-audio; 470M variant has no published CPU timing yet. |
| **Moonshine v2 Streaming** | MIT (streaming models; older non-EN has revenue cap) | German added Aug 2026 | Native streaming, CPU/ONNX, 34 M/123 M/245 M; best candidate once partial transcripts (TRA-4) land. |
| **Nemotron 3.5 ASR Streaming 0.6B** | OpenMDW-1.1 | 40 locales | Native streaming 80 ms–1.12 s chunks; Pipecat ~236 ms median; English-only sibling 221 ms. |
| **Nemotron 3.5 Transcribe 30B** | OpenMDW-1.1 | 40 langs | Lowest open EN/multilingual WER (6.10/4.69%) but datacenter GPU/vLLM; not a laptop default. |
| **Voxtral Mini 4B Realtime** | Apache 2.0 | 13 langs | Native streaming ~480 ms recommended; needs ~16 GB GPU with vLLM. |
| **Distil-Whisper large-v3.5** | MIT | English only | 756 M, better EN WER than large-v3; Whisper drop-in for an English quality profile. |
| **Kyutai STT** | CC BY-4.0 | EN/FR only | No German; skip for German scenario. |

Recommended next step: add **Qwen3-ASR 0.6B** as an optional sherpa-onnx engine
and benchmark it on the 500-clip accuracy catalog against Parakeet TDT v3 and
Whisper `base`/`large-v3-turbo`; also score Cohere Transcribe and Granite
Speech 5.0 for German assist profiles. Keep Whisper for 99-language long-tail
compatibility and never put GPU-only models behind `auto`.

## TTS refresh (beyond `TTS_ANALYSIS.md`)

CTRA already chunks long replies for speech (`CTRA_TTS_CHUNK_CHARS`, sentence
chunk events), so the immediate architectural work is neural voices + Opus +
barge-in rather than basic pipelining.

| Engine | Licence | German | CPU/GPU | Notes |
| --- | --- | --- | --- | --- |
| **Piper** | Engine GPL-3.0; per-voice licences | 53 languages / 178 voices | CPU, ~390 ms first audio (M2) | Still **best first German CPU engine**; run as optional separate process to keep MIT core clean. |
| **Pocket TTS** (Kyutai) | CC BY-4.0 (attribution; cloning repo gated) | 7 langs incl. German (German via Python; ONNX export EN-only) | CPU, 250–430 ms M2 | 100 M, modern quality, optional local voice cloning; strong second candidate. |
| **Qwen3-TTS** | Apache 2.0 | 10 langs incl. German | GPU/MLX, ~97 ms claim; ~400 ms on M2 MLX | 0.6 B/1.7 B, cloning from 3 s, style/voice design; best GPU/Apple-Silicon quality candidate. |
| **Chatterbox Multilingual V3** | MIT | 23+ languages (verify German quality) | GPU/MLX | Cloning, emotion tags; PerTh watermark on all outputs; Flash/Nano variants. |
| **CosyVoice 3** | Apache 2.0 | 9 langs incl. German | GPU | ~150 ms claim, streaming both ways; several companion models; strong Chinese. |
| **MOSS-TTS-Realtime** | Apache 2.0 | Family 20 langs (verify German) | GPU | 1.7 B, ~180 ms on L20 claim; SGLang/vLLM-Omni/llama.cpp. |
| **Ming-3.0-tts** | MIT | 7 langs incl. German | GPU/MLX | Best free-to-ship open Elo (1188, Oct 2026); no published streaming/latency; 44.1 kHz. |
| **Magpie TTS Multilingual** | NVIDIA Open Model License | 12 langs incl. German | GPU/GGUF | 357 M, 5 preset voices, no cloning, ~20 s cap. |
| **Phonon 31M** | 31M English Apache 2.0; 40M German models **CC BY-NC** | German model is non-commercial | CPU, 30–100 ms | Great English latency; German 40M cannot ship freely. |
| **Kokoro-82M** | Apache 2.0 | English-first; German weak | CPU, 900–1300 ms sentence | Great English TTS, not the German upgrade. |
| **Supertonic 3** | OpenRAIL-M | 31 langs | CPU ONNX | **Archived 9 Sep 2026, support ended** — do not adopt. |
| NeuTTS Air/Nano, XTTS v2, F5, VibeVoice, Voxtral TTS, OmniVoice, Fish Drama 3, Breeze, Higgs | mixed — many NC/research/revenue caps | varies | varies | Avoid for the MIT default; see full report for details. |

Recommendations: add **Piper** first (German CPU, optional extra/process);
evaluate **Pocket TTS** for German CPU; keep **Qwen3-TTS 0.6B** as the optional
GPU/MLX quality target; maintain `say`/`espeak`/mock fallbacks. Skip archived
Supertonic, NC German Phonon, and English-first Kokoro for German.

## Unified models, audio understanding and hosted models

- **Unified/speech-to-speech** (LFM3-Audio-2B, Qwen3-Omni, Moshi, Voxtral)
  still should not replace CTRA's deterministic STT → reasoner → action/parser
  contract. Keep TRA-9 as a research track.
- **Local audio understanding:** Gemma 4 E2B/E4B accept audio *input* (not
  transcription/TTS) and could power a local tone/urgency/noise experiment
  instead of sending audio to a hosted multimodal model.
- **OpenCode Go / hosted models:** no TTS model or audio endpoint; chat is
  intended for coding-agent traffic; embeddings and decision models are
  explicitly allowed from other clients; contributor models train on prompts.
  Use hosted models for development, offline evals/judges, batch enrichment,
  or embeddings experiments — never as `auto` fallback or for real
  conversations without per-session explicit opt-in. See
  [`OPENCODE_GO_ANALYSIS.md`](https://github.com/403access/conversation-transcription-reasoning-acting/blob/main/OPENCODE_GO_ANALYSIS.md).

## Suggested implementation order

1. **Measure** — extend REA-7 reasoning evals (EN + DE fixtures, action
   precision/recall, JSON validity, groundedness, TTFT/latency, peak RSS) and
   run the shortlist with the exact `OllamaReasoner` payloads. Publish results.
2. **Catalogue/config** — add current tags to `LLM_FOOTPRINTS`, add a
   `CTRA_LLM_THINK` / per-profile thinking control, strip `message.thinking`
   and inline thought blocks, update dashboard suggestions and copy, update
   profiles only for measured winners.
3. **Supporting local models** — Qwen3-Embedding-0.6B + SQLite vector search
   with a deterministic fake embedder; optional Silero VAD pre-segmenter
   (energy VAD stays the test path); diarization post-pass after deciding the
   speaker schema.
4. **New engine adapters** — optional OpenAI-compatible reasoner (for
   llama.cpp/LM Studio/vLLM/Apple FM), Piper TTS (GPL boundary), Qwen3-ASR
   0.6B behind the `Transcriber` protocol, then Moonshine v2 for partials.

## Open questions

- Does the 8–16 GB target keep `llama3.2:3b`/`qwen3.5:2b` as default and move
  `balanced` to a 4B model, or is the 4B the new default?
- Is thinking mode wanted only for assist/review, or never?
- Fenced JSON vs native tool calling for actions?
- Is GPL-3.0 Piper as an optional external process acceptable? Are CC-BY
  attribution obligations (Parakeet, pyannote Community-1, Pocket TTS) okay?
- Is semantic search a priority, and should diarization be post-session or
  live?
