# CTRA — Model Options & Alternatives Research

**Date:** 14 Dec 2026  
**Scope:** Every model slot in CTRA — reasoning/LLM, embeddings and rerankers, VAD, diarization, STT and TTS — with a deeper focus on the reasoning model catalogue because STT/TTS already have dedicated analyses.  
**Question:** Which other models could CTRA use besides the ones it ships today, which ones are actually worth adding, and how should they fit the local-first architecture?

> **Companion documents:** [`STT_ANALYSIS.md`](./STT_ANALYSIS.md) (12 Dec 2026),
> [`TTS_ANALYSIS.md`](./TTS_ANALYSIS.md) (12 Dec 2026),
> [`OPENCODE_GO_ANALYSIS.md`](./OPENCODE_GO_ANALYSIS.md) (13 Dec 2026),
> [`HARDWARE_ANALYSIS.md`](./HARDWARE_ANALYSIS.md) (12 Dec 2026).
> This document adds the missing reasoning-model research, refreshes the
> STT/TTS landscape for Dec 2026, and covers supporting models CTRA does not
> have yet (embeddings, rerankers, VAD, diarization).

---

## 1. Bottom line

**CTRA already has a working multi-engine architecture; the biggest gap is the
reasoning catalogue.** Its default LLM, `llama3.2:3b`, and its quality profiles
(`gemma3:4b`, `qwen2.5:7b`, `gemma3:12b`) date from 2024–2025. By December 2026
there are newer Apache-2.0 models in the same size class that are stronger at
multilingual work, tool calling and structured output — without requiring a new
runtime or a larger machine.

The ten highest-value findings:

1. **Start with the LLM catalogue, not a new runtime.** Add current-generation
   Ollama tags and measure them on CTRA's own reasoning/action evals first.
   The best live-loop candidates are **`qwen3.5:4b`**, **`granite4.2:3b`** and
   **`gemma4:e4b`**. All are Apache 2.0-friendly (Gemma 4 switched to Apache 2.0),
   fit a 16 GB machine at `num_ctx=4096`, and are multilingual.
2. **Granite 4.2 is the most natural German-first local upgrade.** IBM lists
   German explicitly among 12 supported languages, ships native thinking,
   tool use and structured JSON, and releases 3 B / 8 B / 30 B dense models under
   Apache 2.0. `granite4.2:3b` (2.2 GB) and `granite4.2:8b` (5.3 GB) are excellent
   candidates for the default and review profiles respectively.
3. **Qwen3.5 is the strongest all-round small family.** Four small dense sizes
   (0.8 B / 2 B / 4 B / 9 B) were released in March 2026 under Apache 2.0, with
   256K context, 201 languages/dialects, vision, tools and thinking modes.
   `qwen3.5:4b` is the best live default candidate; `qwen3.5:2b` is the
   8 GB-machine option; `qwen3.5:9b` is the quality-review option.
4. **Gemma 4 E4B is the best Gemma upgrade, not Gemma 3.** Gemma 4 E4B/E2B are
   edge models with a 128K context, audio *input* (understanding), native
   function calling, configurable thinking, and Apache 2.0 licensing. The E4B
   Ollama download is 6.6–9.5 GB and includes embedding/audio encoders, so it is
   heavier than Qwen3.5 4B despite the “effective 4 B” name.
5. **Ministral 3 is the clean Mistral option for German.** 3 B / 8 B / 14 B,
   Apache 2.0, 256K context, explicitly lists German, has vision, native
   function calling and JSON output. It replaces the aging `mistral:7b` tag.
6. **Do not adopt everything that looks good on a leaderboard.** Llama 4 has an
   EU-specific licence restriction for its multimodal models; `phi-4` is
   explicitly not intended for multilingual use; Teuken-7B v0.6 is
   non-commercial; Supertonic 3 was archived in September 2026; several TTS
   and embedding models (XTTS, F5, Jina v3/v5, Voxtral TTS, OmniVoice) are
   non-commercial. CTRA's MIT tree should only vendor or default to permissive
   licenses.
7. **Thinking modes need adapter work before they are safe in the live loop.**
   Qwen3.5, Gemma 4, Granite 4.2 and gpt-oss all support reasoning modes. CTRA's prompt asks for ≤ 80 words and a fenced action block;
   long hidden/inline reasoning increases time-to-first-token and can leak
   `<think>` tags into the prose. Disable thinking for the live path, add
   explicit controls for assist/review profiles, and strip thought channels.
8. **Add a local embedding model before any cloud embedding integration.**
   **Qwen3-Embedding-0.6B** (639 MB, 1024 dims, 32K context, Apache 2.0,
   100+ languages) is the best default for semantic search and memory.
   **EmbeddingGemma 2** (Apache 2.0, multimodal text/image/audio embeddings) and
   **Granite Embedding 311M R2** (Apache 2.0, 32K context) are lighter
   alternatives; **BGE-M3** remains the best single-model hybrid dense+sparse
   option. Qwen3-Embedding-4B has the best measured German retrieval in this
   survey if a GPU/profile can afford it.
9. **Update VAD before chasing STT accuracy.** Silero VAD (MIT, ONNX, about
   2 MB, <1 ms per 30 ms chunk on CPU) is a low-risk optional replacement for
   the energy VAD on real microphones. Keep the energy VAD as the deterministic
   test path.
10. **The 2026 STT/TTS frontier is real but mostly GPU- or license-fragile.**
    For STT, benchmark **Qwen3-ASR 0.6B** (Apache 2.0, via sherpa-onnx int8),
    **Cohere Transcribe 2B** (Apache 2.0, 3.10% German WER on Open ASR),
    **Granite Speech 5.0 2B/470M** (Apache 2.0, German, keyword biasing) and
    **Moonshine v2 streaming** (MIT, German added Aug 2026, CPU). For TTS,
    **Piper** remains the first German CPU addition; evaluate **Pocket TTS**
    (CC BY 4.0, 7 languages incl. German, CPU, voice cloning) and
    **Qwen3-TTS** (Apache 2.0, 10 languages incl. German, GPU/MLX) next.

---

## 2. What CTRA ships today (baseline inventory)

| Slot | Implemented engines/models | Where |
| --- | --- | --- |
| **STT** | `faster-whisper` (`tiny`, `base`, `small`, `medium`, `large-v3`, `large-v3-turbo`, `tiny.en`, `base.en`), optional `sherpa-onnx` Parakeet TDT 0.6B v3, optional macOS 27+ Apple SpeechAnalyzer helper, deterministic mock | `services/core/src/ctra/asr/`, `asr/catalog.py` |
| **Reasoning (LLM)** | Ollama (streaming NDJSON), mock. Default `llama3.2:3b`. Profile stack uses `gemma3:4b`, `qwen2.5:7b`, `gemma3:12b`. Resource catalogue also lists `llama3.2:1b`, `phi4-mini`, `gemma4:e4b-it-qat`, `mistral:7b` | `services/core/src/ctra/llm/`, `profiles/`, `resources.py` |
| **TTS** | macOS `say`, Linux `espeak-ng`/`espeak`, deterministic mock | `services/core/src/ctra/tts/` |
| **VAD / segmentation** | Energy RMS VAD with pre-roll, hangover and forced cuts | `services/core/src/ctra/audio/segmenter.py` |
| **Embeddings / reranking** | None | — |
| **Diarization** | None | — |
| **LLM runtimes** | Ollama only; `auto` probes Ollama `/api/tags` → mock | `engines.py` |
| **LLM context defaults** | `CTRA_LLM_NUM_CTX=4096`, `CTRA_LLM_NUM_PREDICT=160`, `CTRA_LLM_KEEP_ALIVE=30m`, temperature `0.3` | `config.py`, `llm/ollama.py` |

### 2.1 CTRA's actual reasoning contract (what a new model must satisfy)

The model receives a system prompt and one user message:

- System: act as a local assistant listening to a live conversation; answer in
  **at most 80 words**; name what matters now and what should happen next;
  never invent facts; prefer silence over filler; **reply in the language of
  the most recent transcript line**; keep action payloads in that language.
- User: up to `context_utterances` (default 8) timestamped transcript lines,
  `Response language: de|en|…`, optional operator question, then
  “What matters now, and what should happen next?”.
- Output: streamed prose plus, optionally, one fenced block:

````text
```actions
[{"type": "note.add", "payload": {"text": "..."}}]
```
````

- Allowed actions only: `note.add {text}` and `task.create {title}`. The
  executor validates and stores them; unknown/malformed blocks are preserved
  rather than silently dropped.
- Latency is measured end-to-end and as first-token latency; the model can be
  cancelled when new speech arrives; failures degrade to the mock reasoner.

That means the important model properties are not generic chat quality. They
are: **short, grounded responses; German + English output; reliable JSON in a
fence; low TTFT; small RAM; stable behavior with `num_ctx=4096` and
`num_predict=160`; no runaway thinking tokens.**

### 2.2 Gaps found in the current baseline

1. **Reasoning catalogue is two generations old.** `qwen2.5:7b` is from 2024;
   `gemma3:*` and `llama3.2:*` were superseded by Gemma 4 / Qwen3.5 / Granite
   4.2 / Ministral 3 in 2026. The current tags still work, but they are no
   longer the best permissive models at their size.
2. **The reasoning adapter ignores thinking controls.** `OllamaReasoner`
   sends only `temperature`, `num_predict` and `num_ctx`; it does not send
   `think`, ignore `message.thinking`, or strip `<think>` blocks. A model that
   thinks by default can waste the 160-token budget before producing prose or
   leak reasoning into the reply.
3. **No native structured-output path.** Action reliability depends on a
   prompt-formatted fenced block parsed by `split_actions()`. Native Ollama
   `format`/JSON schema or tool calling exists but is not used; roadmap REA-8
   already tracks comparing prose+parse with a structured pass.
4. **Footprint table mixes tags across generations.** `gemma4:e4b-it-qat`,
   `phi4-mini`, `mistral:7b` are in `LLM_FOOTPRINTS` but not in the default
   profiles; `qwen3.5`/`granite4.2`/`ministral-3` are absent. A user picking a
   tag not in the footprint map gets the generic fallback estimate.
5. **STT/TTS analyses predate some shipped code.** The Parakeet engine and
   Apple Speech are now implemented (STT analysis was written before they
   landed); TTS now has chunked speech (`CTRA_TTS_CHUNK_CHARS`), and the Docker
   scheduler has `espeak-ng` installed (the stale note in `voice.md` was called
   out in `TTS_ANALYSIS.md`).
6. **Supporting slots are empty.** CTRA has no embedding/retrieval model, no
   learned VAD and no diarization. Those are feature decisions, not bugs, but
   they define where additional models would create capabilities.
7. **Only one LLM runtime.** Anything that is not Ollama (llama.cpp, MLX-LM,
   LM Studio, vLLM, Apple Foundation Models) cannot be selected, even though
   several expose OpenAI-compatible or Ollama-compatible endpoints.

---

## 3. Constraints and decision filters

CTRA's existing constraints (local-first ADR, offline deterministic tests,
CPU-only operation, small base install, cross-platform, German first-class,
protocol compatibility, MIT-compatible licensing) still apply. Two additional
filters matter for this survey:

| Filter | Why it matters | Applied as |
| --- | --- | --- |
| **Action reliability** | A wrong action is worse than a dropped one | Prefer models with native JSON/tool training; still validate in the executor; require REA-7 evals before defaulting |
| **Memory/context discipline** | Ollama's uncapped default context previously allocated ~17 GB for a 3B model | Always report weights + KV at 4096 tokens; keep `num_ctx` bounded; no 128K default |
| **Licence clarity** | CTRA is MIT and distributable | Prefer MIT/Apache-2.0; document CC-BY attribution; keep GPL/NC models as optional external processes only |
| **European/German usability** | German is a documented first-class scenario | Prefer models that explicitly list German or are proven multilingual; test umlauts and German action payloads |
| **Model churn** | The 2026 landscape changes quarterly | Pin versions/tags in profiles; record licence and source; re-run evals on upgrade; never silently swap model tags |

---

## 4. Reasoning / LLM models — the main research area

### 4.1 What is already in the catalogue, and how it looks in Dec 2026

| Model tag | Params | Context (Ollama) | Licence | Current assessment |
| --- | ---: | ---: | --- | --- |
| `llama3.2:3b` *(default)* | 3.2 B | 128K (Ollama default; CTRA caps at 4096) | Llama 3.2 Community License (not OSI; acceptable-use + 700M MAU clause) | Still a solid low-resource English model and the incumbent baseline, but 2024-era and weaker than 2026 peers in German, tool calling and structured output. Keep as fallback/benchmark baseline. |
| `llama3.2:1b` | 1.2 B | 128K | Llama 3.2 Community | Ultra-light fallback. Qwen3.5 0.8B/2B are stronger modern alternatives if permissive licence matters. |
| `gemma3:4b` | 4 B | 128K | Gemma Terms of Use (not OSI) | Superseded by Gemma 4 E4B (Apache 2.0, native system role, tools, thinking, audio input). |
| `gemma3:12b` | 12 B | 128K | Gemma Terms of Use | Superseded by Gemma 4 12B / Qwen3.5 9B / Granite 4.2 8B in the review tier. |
| `qwen2.5:7b` | 7.6 B | 32K | Apache 2.0 | Legitimate and permissive, but superseded by Qwen3 / Qwen3.5 4B/9B and Granite 4.2 8B. |
| `phi4-mini` | 3.8 B | 128K? | MIT | Microsoft's model card concentrates on English; phi-4 family is explicitly not intended for multilingual use. Not a German candidate. |
| `mistral:7b` | 7.2 B | 32K | Apache 2.0 | Legacy Mistral 7B v0.3; replaced by Ministral 3 3B/8B/14B (256K, tools, vision, German listed). |
| `gemma4:e4b-it-qat` | 4.5 B effective (8 B with embeddings) | 128K | Apache 2.0 (Gemma 4) | Current generation; QAT build works on Apple Metal. Good quality candidate, but 6.6–9.5 GB download is heavy for a “4B”. |

### 4.2 Candidate families (December 2026)

All sizes below are the vendor/Ollama ranges checked in December 2026. Always
re-check the live tag list before pinning, and note that disk download size is
not peak RAM (weights + KV cache + runtime).

#### Tier 0 — ultra-light / edge (≤ 2B or specialist)

| Model / Ollama tag | Params | Download / context | Licence | German | Capabilities | Fit for CTRA |
| --- | ---: | --- | --- | --- | --- | --- |
| **`qwen3.5:0.8b`** | 0.8 B dense | 1.2–1.3 GB · 256K | Apache 2.0 | 201 languages/dialects (vendor) | Vision, tools, thinking; small-series release 2 Mar 2026 | Tiny fallback/demos; test whether 80-word German reasoning + JSON is reliable enough. Don't assume it is. |
| **`qwen3.5:2b`** | 2 B dense | 2.7–3.1 GB · 256K | Apache 2.0 | 201 languages/dialects | Same + tools/thinking | Best small-model candidate for 8 GB machines / low-latency; likely much better than llama3.2:1b. |
| **`gemma4:e2b`** | 2.3 B effective (5.1 B with embeddings) | 4.6–7.5 GB · 128K | Apache 2.0 | 140+ languages trained, 35+ supported | Text/image/**audio input**, tools, thinking, system role | Interesting low-end option with audio understanding, but download and runtime memory are larger than Qwen3.5 2B because of encoders. |
| **`functiongemma:270m`** | 270 M | 301 MB · 32K | Gemma Terms (based on Gemma 3 270M) | English-centric training data; test German | Text-only **function calling** specialist (BFCL Simple 61.6, Multiple 63.5; not a dialogue model) | Not a reasoner. Useful only as a tiny router/classifier experiment (`should_reason`, action type), and should be fine-tuned for CTRA's schema; never replaces the main LLM. |

#### Tier 1 — live-loop workhorses (3–4 B class; the main upgrade target)

| Model / Ollama tag | Params | Download / context | Licence | German | Capabilities | Why it matters |
| --- | ---: | --- | --- | --- | --- | --- |
| **`granite4.2:3b`** | 3 B dense | 2.2 GB · 128K (ext. 512K) | **Apache 2.0** | **Officially listed** (12 languages) | Thinking (`enable_thinking`, `reasoning_effort` low/high), tool use, structured JSON, RAG/dialog/code | Best German-first, permissive, small-footprint candidate. IBM enterprise/governance positioning. Verify tool calling on the 3B specifically. |
| **`qwen3.5:4b`** | 4 B dense | 3.3–4.0 GB · 256K | **Apache 2.0** | **201 languages/dialects** | Vision, tools, thinking; hybrid Gated Delta + sparse MoE family architecture | Best all-round small model; strong multilingual + agentic training. Top recommendation for the default live profile. |
| **`gemma4:e4b`** (or `gemma4:e4b-it-qat`) | 4.5 B effective (8 B with embeddings) | 6.6–9.5 GB · 128K | **Apache 2.0** | 140+ trained / 35+ supported; MMMLU 76.6 | Text/image/**audio input**, native function calling, thinking, system role | Strong quality, local audio understanding; heavier download. Gemma 4 E4B Tau2 42.2, MMLU-Pro 69.4. |
| **`ministral-3:3b`** | 3 B (+0.4 B vision encoder) | 3.0 GB · 256K | **Apache 2.0** | **Explicitly lists German** | Vision, native function calling, JSON output, strong system-prompt adherence | Clean Mistral upgrade over `mistral:7b`; official German support; good structured-output candidate. |
| **`llama3.2:3b`** *(incumbent)* | 3.2 B | 1.9 GB · 128K | Llama 3.2 Community | 8 supported languages including German | Tools (limited in practice), general chat | Keep as low-resource fallback and benchmark baseline. |
| **`qwen3:4b`** *(2025)* | 4 B | 2.5 GB · 256K | Apache 2.0 | 100+ languages | Tools, thinking | Still good, but Qwen3.5 4B is from the same lineage and newer. |
| **`granite4.2:8b`** | 8 B dense | 5.3 GB · 128K | Apache 2.0 | Officially listed | Thinking, tools, JSON | Same family, step up for quality-review/assist. |
| **`qwen3.5:9b`** | 9 B dense | 6.6–7.6 GB · 256K | Apache 2.0 | 201 languages/dialects | Vision, tools, thinking | Quality-review alternative; vendor claims 9B beats much larger models on some evals; measure locally. |
| **`ministral-3:8b`** | 8 B (+vision) | 6.0 GB · 256K | Apache 2.0 | Lists German | Vision, tools, JSON | Strong balanced review/assist option. |
| **`gemma4:12b`** | 12 B dense | 7.7–8.0 GB · 256K | Apache 2.0 | 140+ languages | Text/image, tools, thinking | Gemma 4 quality tier without audio input; reports of slow Ollama generation exist — benchmark on CPU/Mac before using live. |
| **`ministral-3:14b`** | 14 B (+vision) | 9.1 GB · 256K | Apache 2.0 | Lists German | Vision, tools, JSON | Assist/review on 24 GB machines. |

#### Tier 2 — workstation / higher quality

| Model | Params | Download / context | Licence | German | Notes |
| --- | ---: | --- | --- | --- | --- |
| **`gpt-oss:20b`** | 21 B total, 3.6 B active MoE | 14 GB · 128K | Apache 2.0 + usage policy | Not explicitly listed; test | OpenAI open-weight reasoning model; MXFP4; native tools, configurable reasoning effort, full CoT; designed for ~16 GB+ machines. Good quality/review candidate if RAM allows, but heavy for the default 8–16 GB target. |
| **`qwen3.5:27b`** | 27 B dense (family also 35B A3B, 122B) | 17–20 GB · 256K | Apache 2.0 (small 27B per family; check per-size card) | 201 languages/dialects | Vision, tools, thinking; high-quality local option on 24–32 GB+ machines. |
| **`gemma4:26b`** | 25.2 B total, 3.8 B active MoE | 16–19 GB · 256K | Apache 2.0 | 140+ languages | Text/image, tools, thinking; MoE active params make it faster than dense 26B but all weights must be resident. |
| **`gemma4:31b`** | 30.7 B dense | 19–20 GB · 256K | Apache 2.0 | 140+ languages | Text/image; top local Gemma quality; needs 24 GB+ and strong GPU/Mac for live use. |
| **`qwen3.8:27b`** *(Aug 2026)* | 27 B dense | ~21.5 GB planning VRAM at 4-bit/8K | Apache 2.0 (27B; larger Qwen3.8 tiers have custom licences) | 201 languages/dialects | 262K→1M context, released Aug 2026; upper-tier workstation option; check GGUF/Ollama availability and quant quality. |
| **`mistral-small4`** (Mistral Small 4) | 119 B total, 6 B active MoE | too large for laptop RAM; ~60 GB+ weights at 4-bit | Apache 2.0 | Lists German | Server/GPU class; strong German translation performance per 2026 third-party translation benchmark. Not a local-laptop target. |
| **`llama3.3:70b`** | 70 B | ~50 GB at 4-bit | Llama 3.3 Community | 8 supported languages incl. German | Datacenter/64 GB+; old but usable. Not recommended as CTRA default. |
| **Llama 4 Scout / Maverick** | 109 B / 400 B MoE | 70+ GB / 200+ GB | Llama 4 Community + acceptable use | 12 languages (3.3 lists 8, 4 lists 12) | **EU clause:** rights under Section 1(a) for multimodal Llama 4 are not granted to individuals/companies located in the EU. Avoid for an EU-facing MIT project. |

#### German-first and European options (niche / sovereignty)

| Model | Sizes | Licence | Context | Assessment |
| --- | --- | --- | --- | --- |
| **Granite 4.2** | 3B / 8B / 30B | Apache 2.0 | 128K (ext. 512K) | Best mix of explicit German support, permissive licence, tools/JSON/thinking and small size. |
| **Ministral 3** | 3B / 8B / 14B | Apache 2.0 | 256K | Explicit German, tools, vision, strong system prompts. |
| **Qwen3.5** | 0.8B–122B | Apache 2.0 (small series; check per-size for larger) | 256K | 201 languages/dialects; very strong multilingual coverage and tool/agent training. |
| **Gemma 4** | E2B/E4B/12B/26B/31B | Apache 2.0 | 128K–256K | 140+ languages trained; MMMLU strong; audio input on edge models. |
| **EuroLLM** | 9B / 22B (2512) | Apache 2.0 | 32K | Explicit EU language focus (24 EU + 11), German listed; NVFP4/4-bit VRAM ≈ 8.5 / 17.8 GB; research consortium model. Worth a niche German/EU benchmark. |
| **Apertus** (Swiss AI) | 8B/70B v2509; newer v1.1 0.5B–4B and v1.5 | Apache 2.0 + acceptable-use indemnity/filter guidance | 64K | Swiss public-research model, 1811 languages (German not individually named); check newer v1.1 family for edge sizes. |
| **Teuken-7B** (OpenGPT-X) | 7B | v0.4 commercial **Apache 2.0**; v0.6 **CC BY-NC 4.0** | 4K | Explicit 24 EU languages, German-focused training; max 4K context is tight but exactly fits CTRA's `num_ctx`; older (2024) and v0.6 non-commercial. |
| **Phi-4** | 14B / mini etc. | MIT | 16K | Model card says not intended for multilingual use; not recommended for German. |
| **Llama 3.3 / 3.2** | 70B / 3B etc. | Llama Community licences | 128K | German supported but older; 70B too large; 4 has EU clause. |

### 4.3 Benchmarks: what the public numbers do and do not tell us

Vendor benchmarks are useful for screening only; CTRA's task is unusual
(80-word live commentary + fenced JSON actions in German/English). Known
public data points as of Dec 2026:

- **Gemma 4 (Ollama model page):** E4B MMLU-Pro 69.4%, MMMLU 76.6%, GPQA
  Diamond 58.6%, Tau2 42.2%; E2B 60.0 / 67.4 / 43.4 / 24.5; 26B A4B 82.6 /
  86.3 / 82.3 / 68.2; 31B 85.2 / 88.4 / 84.3 / 76.9. E4B/E2B also report
  audio FLEURS 0.08/0.09 and CoVoST 35.54/33.47.
- **FunctionGemma 270M:** BFCL Simple 61.6, Multiple 63.5, Parallel 39.0,
  Parallel Multiple 29.5, Live Simple 36.2, Live Multiple 25.7, Relevance 61.1,
  Irrelevance 73.7. These are tool-calling numbers for a tiny fine-tune, not
  general reasoning.
- **Qwen3.5 family:** vendor reports 201 languages/dialects, MMMLU 88.5 for
  the 397B flagship; the small 0.8B/2B/4B/9B series is positioned as
  on-device/edge, all Apache 2.0, 262K context. Third-party coverage claims
  9B beats some much larger models on selected math/vision benchmarks; treat as
  a reason to measure, not a default decision.
- **Granite 4.2:** IBM positions 3B/8B/30B as enterprise dense reasoning
  models with thinking controls and native tool calling; third-party hands-on
  reviews report the 3B is strongest as a smallest tool/RAG model. Again,
  test on CTRA's prompt rather than trusting agentic benchmark aggregates.
- **Ministral 3:** vendor/Ollama card highlights vision, multilingual,
  system-prompt adherence, native function calling/JSON, Apache 2.0, 256K
  context; separate Open ASR work on Mistral models suggests German
  translation/understanding is strong, but measure reasoning/actions.
- **gpt-oss:** OpenAI/Ollama highlight reasoning, tool use, structured outputs,
  full chain-of-thought and configurable effort; Apache 2.0 plus usage policy.
  It is a larger 14 GB download and targets 16 GB+ systems; not a drop-in for
  the 8 GB target.
- **Qwen3.8 / EuroLLM / Apertus:** documented in 2026 model cards/tables;
  promising for German/EU sovereignty, but less standardised Ollama support and
  fewer independent CTRA-like evals.

**Do not use these numbers to pick a default.** CTRA already has roadmap
task **REA-7 (reasoning evals)** that calls for ten scripted conversations with
expected "what matters" bullets and action precision/recall. That — plus a
German set, action-block validity, TTFT and peak RSS — is the right gate.

### 4.4 Memory, context and quantization

Ollama model downloads observed (Dec 2026):

| Model tag | Disk/download | Context | Rough planning note (weights only) |
| --- | ---: | ---: | --- |
| `qwen3.5:0.8b` | 1.2–1.3 GB | 256K | ~1 GB; easy on 8 GB |
| `qwen3.5:2b` | 2.7–3.1 GB | 256K | ~2.5 GB; 8 GB machine candidate |
| `granite4.2:3b` | 2.2 GB | 128K | ~2 GB; smallest serious German-capable upgrade |
| `ministral-3:3b` | 3.0 GB | 256K | ~2.7 GB (+ vision encoder if used) |
| `qwen3.5:4b` | 3.3–4.0 GB | 256K | ~3.3 GB; 16 GB comfortable at 4K ctx |
| `granite4.2:8b` | 5.3 GB | 128K | ~5 GB; review tier |
| `qwen3.5:9b` | 6.6–7.6 GB | 256K | ~6.5 GB; review tier |
| `gemma4:e4b` | 6.6–9.5 GB | 128K | effective 4.5B + embeddings/audio encoders |
| `gemma4:12b` | 7.7–8.0 GB | 256K | ~7.5 GB |
| `gpt-oss:20b` | 14 GB | 128K | MXFP4; 16 GB+ target |
| `gemma4:26b` | 16–19 GB | 256K | MoE, all weights resident |
| `gemma4:31b` | 19–20 GB | 256K | 24 GB+ |
| `qwen3.5:27b` | 17–20 GB | 256K | 24–32 GB+ |
| `qwen3.8:27b` | ~18–21 GB expected | 262K→1M | ~21.5 GB planning VRAM at 4-bit/8K |

**Planning rules:**

- Weights are not RAM. Add KV cache for `num_ctx` (CTRA defaults to 4096)
  plus runtime overhead. Keep `CTRA_LLM_NUM_CTX=4096`; do not let Ollama fall
  back to a 128K/256K context.
- On an Apple M3 with 24 GB unified memory, 4B–9B models at 4K context leave
  plenty of room; 26B–31B models fit but compete with macOS/browser memory and
  are better for assist/review or when other apps are closed.
- On 8 GB: `qwen3.5:2b` (or `granite4.2:3b` if barely fits) + `num_ctx=2048/4096`.
  On 16 GB: `qwen3.5:4b` / `granite4.2:3b` live, `granite4.2:8b` / `qwen3.5:9b`
  on demand.
- Ollama 0.19 introduced an Apple Silicon MLX backend preview; reports show
  significant gains on smaller models, but cross-platform/CPU behavior and
  memory differ from llama.cpp/Metal. Keep Ollama's default cross-platform path
  for portability and benchmark MLX-tagged variants separately (`*-mlx` tags
  exist for Qwen3.5 and Gemma 4).
- Quantization matters for small models: Q4 is the usual Ollama default; QAT
  builds (e.g. `gemma4:e4b-it-qat`) and NVFP4/MLX builds can improve quality
  or speed on specific hardware. Pin the exact tag/quant in profiles.

### 4.5 Thinking / reasoning mode handling (important adapter change)

Current-generation models expose explicit reasoning modes:

- **Qwen3.5** has thinking and non-thinking modes (family tags list `thinking`).
- **Gemma 4** enables thinking with `<|think|>` in the system prompt and emits
  `<|channel>thought…<channel|>`; E4B/E2B can disable it; models >E4B emit
  empty thought blocks when disabled.
- **Granite 4.2** has `enable_thinking` (default true) and
  `reasoning_effort` low/high; `/set nothink` or options `think` controls it.
- **gpt-oss** has low/medium/high reasoning effort and full CoT access.
- Ollama exposes thinking as a request control (`think`, and/or `message.thinking`
  depending on version).

**Recommendation:**

1. Add an explicit per-session/profile setting: `llm_think` =
   `off | low | high` (default `off` for realtime, `low/high` optional for
   assist/review).
2. In `OllamaReasoner`, send the correct Ollama `think` value, and handle both
   response shapes: if Ollama returns `message.thinking`, don't include it in
   the prose stream; if the model emits inline `<think>…</think>`, strip it
   before `reasoning.delta`/speech/action parsing (or mark it as a separate
   optional reasoning trace event).
3. Because CTRA caps output at `num_predict=160` and the prompt asks for ≤ 80
   words, thinking can consume the whole budget before the answer. Disable it
   in the live loop unless measured TTFT and completion quality justify it.
4. Test speaker-aware language and action payloads with thinking off/on;
   hidden reasoning must never contain an action block that bypasses the parser.

### 4.6 Tool calling vs fenced JSON

- All current candidates can follow the fenced JSON prompt to varying degrees,
  and most now ship native function calling / structured output:
  **Qwen3.5** (tools), **Gemma 4** (native function calling), **Granite 4.2**
  (tools, structured JSON), **Ministral 3** (native function calling/JSON),
  **gpt-oss** (native tools/structured outputs).
- **FunctionGemma 270M** is a specialist: single-turn function calling after
  fine-tuning; not a dialogue reasoner. It could be tested as a tiny routing
  gate (`should_reason`, `action_type`, language hint) without replacing the
  main model.
- CTRA's current contract deliberately uses a small, allow-listed action
  surface (`note.add`, `task.create`) and parses only fenced blocks. Native
  tool calling would require an adapter change and schema validation; roadmap
  REA-8 already asks to compare one streamed prose pass + parse vs a second
  structured pass. Recommendation: keep the fence contract stable for now,
  add a model-comparison eval that measures **JSON validity rate, action
  precision/recall and false-action rate** per candidate, and only then move
  to native tools/structured output.

### 4.7 Other local LLM runtimes

CTRA's `Reasoner` seam is `stream_chat(messages) → AsyncIterator[str]`; the
only real engine is Ollama. Runtimes worth considering as explicit, opt-in
engines (never `auto` fallbacks):

| Runtime | What it buys | What it costs | Fit |
| --- | --- | --- | --- |
| **Ollama** *(today)* | Easiest model management/pull/cache, one HTTP API; now also MLX preview on Apple Silicon | Process dependency, larger idle memory, Ollama-specific API | Keep as default and primary integration. Add think controls. |
| **llama.cpp / `llama-server`** | Single binary, GGUF, CPU/CUDA/Metal/Vulkan, low overhead; exposes OpenAI-compatible server | Another binary/serve mode to manage; manual model files | Good alternative backend if CTRA wants to escape Ollama's memory overhead or support Linux/CPU servers; add via OpenAI-compatible adapter. |
| **MLX / MLX-LM** | Best Apple Silicon throughput for many small models; native unified memory | macOS/Apple-only, Python/MLX stack, separate model formats | Optional macOS profile; benchmark against Ollama's MLX preview before adding a new dependency. |
| **LM Studio** | GUI model management + local OpenAI-compatible server | Another app, not a service dependency | Not a CTRA dependency; useful for manual benchmarks. |
| **vLLM / SGLang** | High-throughput GPU serving, continuous batching, OpenAI-compatible endpoints, structured output | GPU, PyTorch/venv, server ops; wrong default for a laptop | Optional GPU/server profile only; not for the base install. |
| **Apple Foundation Models (`fm` / FoundationModels)** | macOS 27 free, private, offline system model: AFM 3 Core 3B or Core Advanced 20B sparse (1–4B active) on capable Macs; OpenAI-style local server (`fm serve`, model `system`, 127.0.0.1:1976); Python SDK exists | macOS 27+ / Apple Intelligence terms; 8,192-token context; strict guardrails; `fm serve` tool calling does not work, one request at a time; quality/weakness in code/maths/world knowledge and non-English untested | Interesting optional `apple-fm` engine for macOS users who want zero-download reasoning/fallback, similar to Apple Speech. Never default/cross-platform. |
| **Hosted OpenAI-compatible APIs** | Frontier quality without local RAM | Breaks local-first; network latency, quota, privacy, key management | Off by default, per-session opt-in only; see §8. |

**Adapter shape:** introduce an OpenAI-compatible `Reasoner` (SSE parsing,
usage mapping, timeouts, cancellation) that can serve vLLM/LM Studio/llama.cpp/
`fm serve`/hosted APIs, plus optional engine-specific headers (e.g. OpenCode
Go requires `x-opencode-session`). Keep Ollama's NDJSON adapter as-is and keep
`auto` = Ollama → mock.

### 4.8 Recommended reasoning catalogue and profiles

**Add to `LLM_FOOTPRINTS` / dashboard suggestions (small, no new dependency):**
`qwen3.5:2b`, `qwen3.5:4b`, `qwen3.5:9b`, `granite4.2:3b`, `granite4.2:8b`,
`gemma4:e4b`, `gemma4:12b`, `ministral-3:3b`, `ministral-3:8b`,
`ministral-3:14b`, `gpt-oss:20b` (optional/if RAM),
`qwen3.5:0.8b`, `functiongemma:270m` (with a “tool-only specialist” label).

**Suggested built-in profile mapping after REA-7 evals (gated on measured
win, not automatic):**

| Profile | Today | Suggested candidate stack | Rationale |
| --- | --- | --- | --- |
| `balanced` (default live) | `base` + `llama3.2:3b` | `base`/Parakeet + **`qwen3.5:4b`** or **`granite4.2:3b`** (choose by eval) | Best multilingual/action quality per GB; Apache 2.0. Keep `llama3.2:3b` as fallback. |
| `low-latency` | `tiny` + `llama3.2:3b` | `tiny`/`base` + **`qwen3.5:2b`** | Modern 2B with 256K cap, tools/thinking; lighter than Gemma 4 E2B download. |
| `german-office` | `small` (de) + `llama3.2:3b` | Parakeet or `large-v3-turbo`/Apple Speech + **`granite4.2:3b`** or **`ministral-3:3b`** | Explicit German support + permissive licence + small footprint. |
| `gemma-local` | `base` + `gemma3:4b` | `base` + **`gemma4:e4b`** | Apache 2.0, 140+ languages, tools, audio input. |
| `quality-review` | `medium` + `qwen2.5:7b` | `large-v3-turbo`/Parakeet + **`qwen3.5:9b`** or **`granite4.2:8b`** | Better quality, permissive licences, bounded context. |
| `gemma-quality` | `medium` + `gemma3:12b` | `large-v3-turbo` + **`gemma4:12b`** | New Gemma generation; keep assist/on-demand. |
| `digest` | `base` + `llama3.2:3b` | `base`/Parakeet + `qwen3.5:4b` or `granite4.2:3b` | Lower cadence tolerates slightly larger model. |
| `offline-demo` / `capture-only` | mock / none | unchanged | Deterministic tests must not download anything. |

**Do not switch the default until** `qwen3.5:4b`, `granite4.2:3b` and
`gemma4:e4b` are scored on the same EN/DE live fixtures (JSON validity, action
precision/recall, groundedness, TTFT p50/p95, total latency, peak RSS) and the
winning stack fits the 8–16 GB target with `num_ctx=4096`.

---

## 5. Embeddings and rerankers (new capability slot)

CTRA has no memory/search model today. If semantic search over sessions,
retrieval for REA-4's rolling summary, or deduplication is added, the embedder
should be local by default with an optional hosted path (see
`OPENCODE_GO_ANALYSIS.md` §8.2, which proposed Go embeddings; a local default
is preferable and these are the strongest open candidates).

### 5.1 Embedding models for German + English

| Model | Params | Dim (MRL) | Max tokens | Licence | MMTEB | MIRACL German nDCG@10 | Size/Fit |
| --- | ---: | --- | ---: | --- | ---: | ---: | --- |
| **Qwen3-Embedding-0.6B** | 0.6 B | 1024 (32–1024) | 32,768 | **Apache 2.0** | 64.33 | 54.21 | 639 MB in Ollama · 32K · ~1.2 GB FP16 · **CPU-capable default** |
| **Qwen3-Embedding-4B** | 4 B | 2560 (32–2560) | 32,768 | Apache 2.0 | 69.45 | **62.98** | 2.5 GB Ollama · ~8 GB FP16 · GPU/review tier |
| **Qwen3-Embedding-8B** | 7.6 B | 4096 (32–4096) | 32,768 | Apache 2.0 | **70.58** | 61.92 | 4.7 GB Ollama · ~15 GB FP16 · quality tier; 4B wins German retrieval despite lower MMTEB |
| **EmbeddingGemma 2** | 740 M (270 M text + 170 M vision + 300 M audio) | 768 (128–768) | 8,192 | **Apache 2.0** | 61.36 | not listed | ~0.5 GB text-only / ~1.5 GB all encoders; multimodal shared vector space; released Oct 2026 |
| **EmbeddingGemma-300m** | 308 M | 768 (128–768) | 2,048 | Gemma Terms | — | 56.60 | 622 MB Ollama · 2K only; fine for short utterances, weak for long context |
| **Granite Embedding 311M Multilingual R2** | 311 M | 768 (128–768) | 32,768 | Apache 2.0 | — | 50.97 | ~0.6 GB FP16; very long context, lighter German quality |
| **BGE-M3** | 568 M | 1024 (dense + sparse + ColBERT) | 8,192 | **MIT** | 59.56 | 57.59 | ~1.1 GB FP16; best hybrid dense+sparse single model; good CPU choice |
| **multilingual-e5-large-instruct** | 560 M | 1024 | 512 | MIT | 63.22 | 43.37 | short 512-token limit and weaker German retrieval; keep for existing E5 deployments |
| jina-embeddings-v2-base-de | 161 M | 768 | 8,192 | Apache 2.0 | — | — | German/English bilingual; older but tiny; custom code (`trust_remote_code`) |
| jina-embeddings-v3 / v4 / v5 | 572M / 3B / 677M | 1024+ | 8K–32K | **CC BY-NC / Qwen Research / CC BY-NC** | — | — | High scores but **non-commercial** without a Jina licence; avoid for MIT distribution |

**Recommendation:** default to **Qwen3-Embedding-0.6B** (639 MB, Apache 2.0,
32K context, good German) for local semantic search and memory. Use
**EmbeddingGemma 2** if multimodal embeddings (text/image/audio in one index)
or an Apache-2.0 Google-stack preference matters. Use **BGE-M3** if hybrid
dense+sparse retrieval without a second model is valuable. Use
**Qwen3-Embedding-4B** only as an opt-in quality profile on GPU-capable
hardware. Qwen3-Embedding expects an English task instruction on the query
side (`Instruct: … Query: …`); omitting it drops retrieval quality by ~1–5%.
Store the model id + revision + dimension + instruction convention with every
vector and re-embed on any change.

### 5.2 Rerankers (optional second stage)

| Model | Params | Context | Licence | Notes |
| --- | ---: | ---: | --- | --- |
| **Qwen3-Reranker-0.6B** | 0.6 B | 32K | Apache 2.0 | 100+ languages, task instruction; MTEB-R 65.80, MMTEB-R 66.36, MLDR 67.28 (Qwen card). Best small local reranker. |
| **Qwen3-Reranker-4B** | 4 B | 32K | Apache 2.0 | Stronger quality (MTEB-R 69.76 per third-party summary); GPU/profile tier. |
| **BGE-reranker-v2-m3** | ~0.6 B | 8K | check model card | Standard multilingual baseline; lower MTEB-R (~57.03). |

Start without a reranker; add Qwen3-Reranker-0.6B only if retrieval evals show
precision problems. Core text search needs no reranker.

---

## 6. Voice activity detection (VAD)

CTRA's energy VAD is deterministic and good for tests/mocks, but real
microphones bring background noise, varying gain and distant speakers.
Candidate replacements/additions:

| Model / engine | Licence | Size / runtime | Performance | Fit |
| --- | --- | --- | --- | --- |
| **Silero VAD** | **MIT** | ~2 MB ONNX; 30+ ms chunks | <1 ms per chunk on one CPU thread; ~110× faster than real time on a 60 s clip (third-party ONNX benchmark); v6 exists | **Best first addition.** Optional ONNX pre-segmenter behind `TranscriptionSegmenter`; fall back to energy VAD on failure. Keep energy VAD for tests. Check sherpa-onnx version support for v6 (tracked in sherpa-onnx issue #2748); v5 ONNX works today. |
| **TEN VAD** | permissive/open (check repo) | small ONNX | Competitive with Silero in community benchmarks | Alternative; less established in CTRA ecosystem. |
| **sherpa-onnx VAD** | Apache-2.0 runtime | bundles Silero ONNX models | Already part of optional `sherpa-onnx` dependency; exposes `VoiceActivityDetector` | Could be integrated without adding a new runtime for users with `stt-sherpa`. |
| **WebRTC VAD** | BSD-style | tiny C | Very fast, older GMM-based; more false positives on noisy audio | Not preferred over Silero. |
| **Semantic turn detection** (e.g. livekit/Pipecat smart-turn models) | varies | small ONNX/GPU | Predicts end-of-turn from text+prosody; useful for barge-in/turn taking | Future; CTRA closes segments on silence, not full duplex yet. |

**Recommendation:** add Silero VAD (MIT) as an optional ONNX pre-segmenter,
keeping the energy VAD as the deterministic mock/test path. Measure false
segments, missed quiet speech and hallucinations on real-mic recordings before
changing defaults. This pairs with the confidence guard recommended in
`STT_ANALYSIS.md`.

---

## 7. Diarization (who spoke when)

Diarization is on the roadmap (TRA-6) and is a prerequisite for speaker-aware
transcripts/actions. It is deliberately not in the live v0.1 path yet.

| Option | Licence | Deployment | Accuracy / notes | Fit |
| --- | --- | --- | --- | --- |
| **pyannote Community-1** (`speaker-diarization-community-1`, pyannote.audio 4.0) | Code MIT; pipeline weights **CC-BY-4.0** | GPU/PyTorch self-hosted | 17.0% DER AMI-IHM, 19.9% AMI-SDM, 20.2% DIHARD 3 fully automatic (no oracle VAD, no forgiveness collar, overlap scored); no speaker-count ceiling; language-agnostic | **Best open accuracy baseline** for post-session diarization; adds PyTorch/GPU weight, so optional extra only. |
| **NVIDIA Sortformer** (v1 / streaming v2) | Open (check model card) | GPU/NeMo | End-to-end; streaming v2; **max 4 speakers**, degrades beyond; training mostly English | Good for English ≤4-speaker live meetings if NeMo is already present; not German-first proof. |
| **sherpa-onnx speaker diarization** | Apache-2.0 runtime; check bundled model licences | CPU/ONNX | Clustering pipeline using segmentation + speaker embeddings; low install weight | Good CPU-first CTRA fit for optional diarization without PyTorch; verify German/meeting accuracy and licences of model files. |
| **DiariZen** | open-source code; **weights CC BY-NC** per community comparisons | GPU/PyTorch | Competitive open DER, WavLM-based | Strong research baseline but non-commercial weights block default distribution; avoid for MIT product defaults. |
| SpeechBrain / Kaldi recipes | Apache/MIT | self-managed | Research recipes; not comparable end-to-end numbers | Not recommended as product engines. |
| Hosted APIs (pyannoteAI Precision, AssemblyAI, Deepgram, Speechmatics) | commercial | cloud | Best turnkey accuracy, streaming options | Off by default, per-session opt-in only, audio leaves machine. |

**Recommendation:** decide the transcript schema first (speaker id per segment?
per word? labels local to session?), then add diarization as an optional
post-processing pass rather than in the live loop. Start with pyannote
Community-1 for accuracy reference and sherpa-onnx for CPU/no-PyTorch; keep
model weights optional and attribute CC-BY-4.0. Do not ship DiariZen weights
under the MIT default until commercial terms are resolved.

---

## 8. STT refresh — what changed since `STT_ANALYSIS.md` (12 Dec 2026)

`STT_ANALYSIS.md` already covers the architecture, faster-whisper baseline,
Parakeet TDT v3 recommendation (now implemented via sherpa-onnx) and Long-tail
Whisper policy. Since then, the 2026 open-ASR landscape added several strong
Apache/MIT models. Summary as of Dec 2026 (numbers from the Open ASR
Leaderboard read Nov 5 2026, via Micdrop's Dec 8 update, plus vendor cards):

| Model | Params | Licence | Languages / German | Streaming | EN WER (Open ASR Nov 2026) | Runtime / fit |
| --- | ---: | --- | --- | --- | ---: | --- |
| **Qwen3-ASR 0.6B / 1.7B** | 0.6 B / 1.7 B | **Apache 2.0** | 30 languages + 22 Chinese dialects incl. German; auto language detection | vLLM streaming (1.7B; no published delay); 0.6B offline via sherpa-onnx int8 ≥1.12.34 with hotword lists | 0.6B: 6.99% · 1.7B: 6.14% EN / 6.56% multilingual | **Best next CPU candidate: 0.6B via sherpa-onnx.** 1.7B GPU quality tier. |
| **Cohere Transcribe** (`cohere-transcribe-03-2026`) | ~2 B | **Apache 2.0** | 14 languages; **German 3.10% WER** on Open ASR multilingual | No (offline); needs explicit language; no timestamps/speaker labels; VAD recommended | 6.72% EN | sherpa-onnx int8, Transformers/vLLM/GGUF/mlx-audio/Transformers.js; good German quality candidate. |
| **Granite Speech 5.0 2B / 470M** | 2.3 B / 470 M | **Apache 2.0** (avoid `-nc` variant) | 6 languages incl. **German**, EN/FR/DE/ES/PT/JA; keyword biasing up to 2,000 terms | No (offline; up to ~2-min segments recommended) | 2B: 6.59% EN; 470M CTC: 7.34% EN, 21,435× RT on board GPU | IBM recommends Q8_0 GGUF for llama.cpp; mlx-audio on Apple Silicon; 470M has no published CPU timing yet. Strong keyword-biasing feature for names/actions. |
| **Moonshine v2 Streaming** | 34 M / 123 M / 245 M | **MIT** (streaming models incl. German added Aug 2026; older non-English models have revenue-capped licence) | EN + 7 more incl. **German** | **Native streaming** (80 ms lookahead) | Not on current board; vendor says 6.65% on old board for Medium | C++/ONNX, sherpa-onnx ≥1.12.28, CPU/RPi; 38–59 ms delay on MacBook, 165–269 ms Linux x86 (vendor). Best CPU streaming candidate after TRA-4 partials. |
| **Nemotron Speech Streaming 0.6B / 3.5 ASR Streaming 0.6B** | 0.6 B | English: NVIDIA Open Model License; multilingual 3.5: **OpenMDW-1.1** | English only / 40 locales incl. German | **Native streaming** (80 ms–1.12 s chunks) | 7.37% EN (English); multilingual 10.85% EN | NeMo and sherpa-onnx int8 exports; Pipecat median 221 ms EN / 236 ms multilingual from end of speech. GPU or CPU via NeMo-Speech.cpp; multilingual streaming worth benchmarking. |
| **Voxtral Mini 4B Realtime** | 4 B | **Apache 2.0** | 13 languages (verify German on the model card) | **Native streaming**, 80 ms–2.4 s delay (480 ms recommended) | 9.59% EN / 9.36% multilingual | vLLM on 16 GB GPU, Transformers.js ONNX, community MLX/C ports; too heavy for CPU default. |
| **Nemotron 3.5 Transcribe** | 30 B MoE (~4 B active) | OpenMDW-1.1 | 40 languages | No (offline up to 1 h) | **6.10% EN / 4.69% multilingual / 10.52% long** | Datacenter GPU / vLLM/SGLang; accuracy ceiling, not local-laptop default. |
| **Parakeet TDT 0.6B v3** *(implemented)* | 0.6 B | CC-BY-4.0 | 25 European incl. German + auto-detect | No (chunked via NeMo; CTRA uses closed segments) | 7.03% EN; 5.38% FR | Current CTRA optional engine; CPU int8 via sherpa-onnx; still excellent CPU balance. |
| **Whisper large-v3 / turbo** *(implemented)* | 1.55 B / 809 M | MIT / Apache 2.0 for large-v3 | 99 languages | No (30 s window; faster-whisper chunks) | 8.18% / 8.68% EN | Universal long-tail fallback; short clips pay fixed cost. |
| **Distil-Whisper large-v3.5** | 756 M | MIT | English only | No | 7.55% EN | Whisper drop-in for English quality profile; not in CTRA catalogue yet. |
| **Canary 1B v2 / Canary-Qwen 2.5B** | 1B / 2.5B | CC-BY-4.0 | 25 European / English only | Limited / no | Canary-Qwen 6.83% EN | GPU/NeMo-centric; Canary 1B v2 covers European but int8 exports reported unreliable; not first choice. |
| **Kyutai STT** | 1 B / 2.6 B | CC-BY-4.0 | EN/FR (1B), EN (2.6B) | Native, 0.5 s / 2.5 s delay | Not on board | GPU/MLX, no German; skip for German scenario. |
| **VibeVoice-ASR** | — | MIT | multilingual? (check) | No, hour-long pass with speaker labels | — | Interesting for meeting recordings + diarization; verify German model card. |
| **Omnilingual ASR** | multiple | Apache 2.0 | 1,600+ languages | No, up to 40 s | — | Long-tail language option only. |
| **SenseVoice** | small | custom FunASR licence “reference/learning” | ZH/EN/JA/KO/YUE (no German) | Streaming zipformer variants | — | Licence problematic + no German; skip. |

**STT recommendations:**

1. Keep `faster-whisper` as default for 99-language compatibility and
   `sherpa-onnx` Parakeet TDT v3 as optional CPU engine; Apple Speech stays
   macOS 27+ opt-in.
2. Add **Qwen3-ASR 0.6B** as the next optional CPU engine candidate
   (`sherpa-onnx` int8, Apache 2.0, hotwords, 30 languages incl. German) and
   benchmark it against Parakeet TDT v3 and Whisper `base`/`large-v3-turbo` on
   the 500-clip catalog. It is the best combination of permissive licence,
   multilingual coverage and CPU feasibility among the 2026 arrivals.
3. Benchmark **Cohere Transcribe 2B** and **Granite Speech 5.0** for German
   quality/assist profiles (Apache 2.0); Granite Speech's keyword biasing is
   attractive for names and action payloads, but verify runtime story and
   licensing of the exact checkpoint.
4. If/when partial transcripts (TRA-4) land, evaluate **Moonshine v2** (MIT,
   streaming, German, CPU) and **Nemotron 3.5 ASR Streaming 0.6B** (40 locales,
   OpenMDW-1.1) behind a versioned `utterance.partial` contract.
5. Do not add GPU-only Nemotron 3.5 Transcribe / Qwen3-ASR 1.7B / Voxtral
   Realtime to `auto`; keep them behind explicit GPU/quality profiles.

---

## 9. TTS refresh — what changed since `TTS_ANALYSIS.md` (12 Dec 2026)

CTRA currently speaks via `say` / `espeak-ng` / mock and already has sentence
chunking (`CTRA_TTS_CHUNK_CHARS=240`, `speech` chunk events exist in the
protocol/runtime). The TTS analysis's first recommendation — Piper for German
CPU — is still correct. What changed in 2026:

| Engine / model | Params | Licence | German | Cloning | First audio (measured/claimed) | Fit |
| --- | ---: | --- | --- | --- | --- | --- |
| **Piper** (OHF `piper1-gpl`) | 21–137 MB per voice | Engine **GPL-3.0**; per-voice licences | **Yes** (53 languages / 178 voices; v1.8.0 Sep 2026) | No | ~390 ms M2 CPU; very fast RTF | **Best first German CPU engine**; keep separate process/optional extra to respect GPL; review voice terms. |
| **Pocket TTS** (Kyutai) | 100 M | **CC BY-4.0** (attribution; cloning repo gated on consent) | **Yes** (7 langs incl. German; German currently via Python, ONNX export English-only) | Yes, from short recording | 250–430 ms M2 CPU (Micdrop); ~200 ms / 6× RT on 2 cores M4 (Kyutai) | Best second CPU candidate; modern, small, cloning optional; benchmark German quality and Python dependency. |
| **Phonon 31M** (Gradium) | 31 M (English); 40M models EN/FR/DE/ES/PT | 31M **Apache 2.0** (English only); 40M models **CC BY-NC 4.0** | German model is **non-commercial** | Custom voice via Gradium API | 30–100 ms one M2 core | Great English CPU latency; **German 40M is NC** → do not ship as default; optional English-only CPU engine. |
| **Kokoro-82M** | 82 M | Apache 2.0 | English-first; German not officially in v1.0; weak for German | No | 900–1300 ms whole sentence M2 CPU; ~92 MB q8 ONNX | Most-downloaded English TTS, but not the German answer. |
| **Qwen3-TTS** | 0.6 B / 1.7 B | **Apache 2.0** | **Yes** (10 langs incl. German) | Yes, from 3 s; VoiceDesign; style instructions | 97/101 ms claim on GPU; ~400 ms on M2 via mlx-audio | **Best modern GPU/Apple-Silicon quality candidate**; Apache 2.0; heavier install (vLLM-Omni/mlx-audio). |
| **Chatterbox Multilingual V3** (Resemble) | 110 M–0.5 B family | MIT | Multilingual V3 23+ langs (verify German) | Yes, 5–10 s; emotion settings | Flash ~118 ms claim GPU; Nano 3× RT on 8 CPU cores claim | Strong GPU/MLX family; every output has PerTh watermark; test German quality and CPU latency. |
| **CosyVoice 3** (Tongyi) | 0.5 B | Apache 2.0 | **Yes** (9 langs incl. German + 18 Chinese dialects) | Yes, cross-lingual | ~150 ms claim (hardware unnamed); streaming both directions | GPU serving via vLLM/TensorRT; several companion models; best Chinese, solid multilingual. |
| **MOSS-TTS-Realtime** | 1.7 B | Apache 2.0 | Family 20 langs (31 in 8B); verify German | Yes, 3–10 s | 180 ms claim on L20 GPU | GPU voice-agent model; SGLang/vLLM-Omni/llama.cpp; family also 8B dialogue. |
| **Ming-3.0-tts** (Ant) | 0.5 B | MIT | **Yes** (7 langs incl. German + Cantonese/Sichuanese) | Yes; voice design; emotion/speed/pitch | No published streaming/latency | Best Artificial Analysis Elo 1188 among freely shippable open models (Oct 2026); 44.1 kHz; GPU/MLX; no streaming docs yet. |
| **Magpie TTS Multilingual** (NVIDIA) | 357 M | NVIDIA Open Model License | **Yes** (12 langs incl. German) | No (5 preset voices; cloning removed) | 239 ms on 4 threads M5 CPU claim by Gradium; no official streaming | GPU/NeMo/Riva + GGUF Q8_0 332 MB; 20 s generation cap; enterprise-friendly licence; high English WER on hard sentences (27.51% Gradium). |
| **NeuTTS Air / Nano** | small | Air Apache 2.0; Nano free only <$5M revenue (per Micdrop) | Nano includes German | Yes, 3 s | ~2.95 s first audio Nano (Picovoice CPU test) | Cloning edge option; revenue cap/complex terms — not default. |
| **Supertonic 3** | 99 M | OpenRAIL-M | 31 langs incl. German | No | CPU ONNX | **Archived 9 Sep 2026, support ended** — TTS_ANALYSIS's “evaluate next” advice is stale; do not adopt. |
| **Soprano 1.1** | 80 M | Apache 2.0 | English only | No | ~1.7 s first audio (Picovoice) | English-only CPU curiosity; not German. |
| **XTTS v2 / F5 / VibeVoice / Voxtral TTS / OmniVoice / Fish Drama 3 / Breeze / Higgs** | vary | **NC / research / revenue caps / withdrawn** | varies | varies | — | Avoid for MIT default; commercial terms blocked. Chatterbox/Kokoro etc. as above. |

**TTS recommendations:**

1. **Add Piper as the first optional neural TTS engine** (separate process,
   GPL boundary documented, voices optional download). Pick a well-licensed
   German voice and measure blind quality vs `say`/`espeak` on the existing
   clip/harness.
2. Evaluate **Pocket TTS** next for CPU German (CC BY-4.0, Python path); it is
   the only small CPU model with local voice cloning, but voice cloning remains
   a deliberate product/consent decision.
3. Keep **Qwen3-TTS 0.6B** as the optional GPU/Apple-Silicon quality research
   target (Apache 2.0, German, streaming, cloning), not a base-install
   dependency.
4. Keep `say`/`espeak`/mock defaults so Docker/CI/offline still work; finish
   the architectural items from `TTS_ANALYSIS.md`: streaming chunks/Opus,
   acoustic barge-in, rate/pitch controls, cached phrases, and fix stale
   Docker voice docs.
5. Do not adopt Supertonic (archived), German Phonon 40M (NC), Kokoro for
   German, or NC/research models.

---

## 10. Unified / speech-to-speech and audio-understanding models

Still not an implementation shortcut for CTRA's deterministic tool-call
contract, but worth tracking:

| Model | What it replaces | Notes |
| --- | --- | --- |
| **LFM3-Audio-2B** (Liquid AI) | STT + LLM + TTS | 18 speech languages incl. German; streaming 16 kHz in, text/tools/24 kHz speech out; voice chat/reasoning English-first; GGUF/MLX/ONNX; already tracked as TRA-9. |
| **Qwen3-Omni** | STT + LLM + TTS | Multilingual, Apache 2.0, heavy. |
| **Moshi** (Kyutai) | Full-duplex voice loop | EN/FR, CC-BY 4.0, ~7 B; true simultaneous listen/speak/barge-in; GPU. |
| **Voxtral** (Mistral) | STT + LLM | Real-time audio understanding; open weights Apache 2.0 (Mini 4B); GPU. |
| **Gemma 4 E2B / E4B** | Audio *understanding* (not transcription/TTS) | Local model can take audio input for tone/urgency/noise/emotion experiments; 300 M audio encoder; FLEURS 0.08/0.09. Interesting local alternative to sending audio to a hosted multimodal model (see `OPENCODE_GO_ANALYSIS.md` §4.4). |
| **EmbeddingGemma 2** | Multimodal embedding | Text/image/video/audio mapped into one 768-d vector space; could support local multimodal search later. |

**Recommendation:** keep TRA-9 as a research track. Do not let a unified model
replace the small action executor/parser until it matches the action contract
and privacy/latency requirements. A Gemma 4 E4B local audio-understanding
experiment (tone/urgency hint) is the lowest-effort research probe.

---

## 11. Hosted / cloud models and OpenCode Go

`OPENCODE_GO_ANALYSIS.md` already did a full survey of the 37-model OpenCode
Go catalogue as of 13 Dec 2026 (31 chat, 3 decision, 3 embedding; no TTS
model or audio endpoint; chat requires `x-opencode-session`; coding-agent
traffic policy; some contributor models train on prompts; ZDR flags vary).
Its bottom line still holds: **Go is useful for development, evals/judging,
batch enrichment and embeddings experiments; it should not become CTRA's
runtime backend or `auto` fallback.**

Additional hosted context for Dec 2026:

- Direct providers/frontier models named in the Go catalogue include Claude
  Haiku 5.5, GPT-6 Luna, GPT-5.6 Luna, Gemini 4 Argon, DeepSeek V4.1 Flash /
  V4 Pro, Grok 4.7, Kimi K3.1 Pro, GLM-5.3/5.4, Qwen3.8 Flash/Plus/Max,
  Qwen4 Max, MiniMax M3.1/M4, MiMo-V2.6 Pro, etc. Prices/allowances change;
  re-read live model lists before budgeting.
- Alternative access routes: direct OpenAI/Anthropic/Google/Mistral/DeepSeek/
  Alibaba APIs, EU-hosted providers, OpenRouter-style aggregators, Groq/Together/
  DeepInfra/Fireworks for open-weight hosted inference, and hosted speech APIs
  (AssemblyAI, Deepgram, ElevenLabs, Cartesia, Deepgram Aura, etc.). All send
  transcript text or audio off-machine.
- **European/sovereign angle:** Mistral API (French), EU-hosted inference
  providers (STACKIT, IONOS, Mittwald, T-Systems, etc.), Mistral Embed /
  Voxtral API and regional cloud offerings may matter for GDPR-sensitive
  German users; still require explicit opt-in and a clear data-flow badge.
- OpenAI is deprecating `whisper-1`, `gpt-4o-transcribe` and
  `gpt-4o-mini-transcribe` on 26 Feb 2027 (per `STT_ANALYSIS.md`); any hosted
  STT integration must target `gpt-transcribe`/`gpt-live-transcribe`, not old
  names.

**Rules if any hosted model is added:** separate provider key env vars, a
per-session toggle off by default, visible `local: false` badge + provider/
model/retention note, redaction/audit logging, timeouts/cancellation, and
fallback to local/mock. Never use contributor/training-on-data models for real
conversations. Prefer Console pay-as-you-go or a dedicated provider over a
coding-agent subscription for product traffic.

---

## 12. Fit matrix (scored against CTRA's constraints, 5 = best)

| Option | Local-first | Offline tests | German | CPU / 8–16 GB | Install weight | Action/JSON fit | Latency | Licence | Overall |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `llama3.2:3b` (today) | 5 | 5 | 3 | 5 | 4 | 3 | 4 | 3 (Llama licence) | **3.8** |
| `qwen3.5:4b` | 5 | 4 | 5 | 4 | 4 | 5 | 4 | 5 (Apache) | **4.5** |
| `qwen3.5:2b` | 5 | 4 | 5 | 5 | 4 | 4 | 5 | 5 | **4.6** |
| `qwen3.5:9b` | 5 | 4 | 5 | 3 | 3 | 5 | 3 | 5 | **4.1** |
| `granite4.2:3b` | 5 | 4 | 5 (listed) | 5 | 5 | 4–5 | 5 | 5 | **4.7** |
| `granite4.2:8b` | 5 | 4 | 5 | 3 | 4 | 5 | 3 | 5 | **4.3** |
| `gemma4:e4b` | 5 | 4 | 5 | 3 | 3 | 5 | 3–4 | 5 | **4.2** |
| `gemma4:12b` | 5 | 4 | 5 | 2 | 3 | 5 | 2–3 | 5 | **3.8** |
| `ministral-3:3b` | 5 | 4 | 5 | 4 | 4 | 5 | 4 | 5 | **4.5** |
| `ministral-3:8b` | 5 | 4 | 5 | 3 | 3 | 5 | 3 | 5 | **4.1** |
| `gpt-oss:20b` | 5 | 4 | 3 (test) | 2 | 2 | 5 | 3 | 5 (+policy) | **3.6** |
| `gemma4:26b/31b` | 5 | 4 | 5 | 1–2 | 1–2 | 5 | 2 | 5 | **3.5** |
| `qwen3.5:27b` / `qwen3.8:27b` | 5 | 4 | 5 | 1–2 | 1–2 | 5 | 2 | 5 | **3.5** |
| `functiongemma:270m` (router only) | 5 | 4 | 2 | 5 | 5 | 3–4 | 5 | 3 | **3.6** |
| Apple Foundation Models (`fm`) | 5 | 4 | 3? | 5 (macOS 27) | 5 | 3 (no tools via serve) | 4 | 3 (Apple terms) | **3.7** |
| vLLM/GPU-hosted local (Qwen3.5 etc.) | 5 | 3 | 5 | 1–2 | 1 | 5 | 4 | 5 | **3.5** |
| OpenCode Go / hosted reasoner | 1 | 1 | 5 | 5 | 5 | 4–5 | 3 | 3–4 | **3.1** |
| Qwen3-Embedding-0.6B | 5 | 4 | 5 | 5 | 4 | n/a | 5 | 5 | **4.7** |
| Qwen3-Embedding-4B | 5 | 4 | 5 | 2 | 2 | n/a | 4 | 5 | **3.9** |
| EmbeddingGemma 2 | 5 | 4 | 4 | 5 | 4 | n/a | 5 | 5 | **4.5** |
| BGE-M3 | 5 | 4 | 4 | 5 | 4 | n/a | 4 | 5 | **4.4** |
| Silero VAD | 5 | 4 | n/a | 5 | 5 | n/a | 5 | 5 | **4.8** |
| pyannote Community-1 | 5 | 3 | 5 (lang-agnostic) | 2 | 1 | n/a | 2 | 4 (CC-BY) | **3.4** |
| sherpa-onnx diarization | 5 | 4 | 4 | 5 | 4 | n/a | 4 | 4–5 | **4.3** |
| Piper TTS | 5 | 4 | 5 | 5 | 4 | n/a | 5 | 3 (GPL engine) | **4.2** |
| Pocket TTS | 5 | 4 | 5 | 5 | 4 | n/a | 4 | 5 | **4.4** |
| Qwen3-TTS 0.6B | 5 | 3 | 5 | 2 | 2 | n/a | 4 | 5 | **3.8** |
| Qwen3-ASR 0.6B (sherpa) | 5 | 4 | 4–5 | 4 | 4 | n/a | 4 | 5 | **4.3** |
| Cohere Transcribe 2B | 5 | 4 | 5 (DE 3.1%) | 3 | 3 | n/a | 3 | 5 | **4.0** |
| Granite Speech 5.0 2B/470M | 5 | 4 | 5 (DE) | 3 | 3 | n/a | 3 | 5 | **4.0** |
| Moonshine v2 streaming | 5 | 4 | 5 (DE Aug 2026) | 5 | 5 | n/a | 5 | 5 | **4.7** |
| Nemotron 3.5 ASR Streaming 0.6B | 5 | 4 | 4 (40 locales) | 3–4 | 4 | n/a | 5 | 4–5 | **4.3** |

---

## 13. Recommended stacks by machine

| Machine / scenario | STT | LLM (live) | LLM (review/assist) | TTS | Extras |
| --- | --- | --- | --- | --- | --- |
| **Demo / CI / air-gapped** | mock | mock | mock | mock | Energy VAD; deterministic tests unchanged |
| **8 GB CPU-only** | Whisper `tiny`/`base` or Parakeet | **`qwen3.5:2b`** (or `granite4.2:3b` if it fits) at `num_ctx=2048–4096`, thinking off | not recommended | `espeak`/`say` or Piper later | Silero optional; skip embeddings on-device if tight |
| **16 GB laptop** | Whisper `base`/Parakeet TDT v3 | **`qwen3.5:4b`** or **`granite4.2:3b`** (benchmark winner) | `granite4.2:8b` / `qwen3.5:9b` on demand | `say`/`espeak` → Piper | Qwen3-Embedding-0.6B (search); Silero VAD |
| **24 GB Apple M3 (current dev machine)** | Parakeet TDT v3 / Apple Speech / faster-whisper `base`–`large-v3-turbo` | **`qwen3.5:4b`** or **`granite4.2:3b`**; **`gemma4:e4b`** candidate | `qwen3.5:9b`, `granite4.2:8b`, `gemma4:12b`, `ministral-3:8b/14b`, optional `gpt-oss:20b` | Piper + Pocket TTS eval; Qwen3-TTS via MLX optional | Qwen3-Embedding-0.6B/4B, Silero VAD, sherpa-onnx diarization/pyannote post-process |
| **Workstation / 32 GB+ GPU** | Qwen3-ASR 1.7B / Nemotron 3.5 Transcribe / Voxtral Realtime / Cohere/Granite Speech | `qwen3.5:9b` / `gemma4:12b` / `gpt-oss:20b` | `qwen3.5:27b`, `gemma4:26b/31b`, `qwen3.8:27b`, `mistral-small4` (server) | Qwen3-TTS / CosyVoice 3 / Chatterbox / Ming 3.0 | Qwen3-Embedding-4B, Qwen3-Reranker-0.6B, pyannote/GPU diarization |
| **EU-sovereign / permissive-only** | Whisper/Parakeet/Apple/Qwen3-ASR | Granite 4.2 / Qwen3.5 / Gemma 4 / Ministral 3 | EuroLLM/Apertus niche benchmarks; avoid Llama 4, Phi-4 for German | Piper / Pocket TTS / Qwen3-TTS | Apache/MIT models only; avoid NC weights |

---

## 14. Implementation plan and suggested changes

This is research, not an implementation mandate, but the change set is small
enough to plan concretely.

### Phase 0 — Measure before choosing (prerequisite)

1. **Extend REA-7 reasoning evals** with:
   - 10+ scripted EN and 10+ DE conversations (short turns, names, numbers,
     umlauts, mixed language, prompt-injection lines).
   - Expected bullets for "what matters now"; action fixtures for
     `note.add`/`task.create` and no-action turns.
   - Metrics: groundedness, action precision/recall, JSON fence validity,
     false-action rate, language match, TTFT p50/p95, total latency, peak RSS,
     tokens/s, exact model/tag/quant/context.
2. Add a tiny harness or pytest-marked script that sends the exact
   `OllamaReasoner` payloads (`temperature=0.3`, `num_ctx=4096`,
   `num_predict=160`) to a list of candidate tags and writes a Markdown/JSON
   report. Keep CI offline (mock HTTP server); run real models manually/locally
   like `make eval-asr`.
3. Run the first comparison at minimum:
   `llama3.2:3b`, `qwen3.5:2b`, `qwen3.5:4b`, `qwen3.5:9b`, `granite4.2:3b`,
   `granite4.2:8b`, `gemma4:e4b`, `gemma4:12b`, `ministral-3:3b`,
   `ministral-3:8b`, `gpt-oss:20b` (if hardware allows), with thinking
   off and on for assist/review.
4. Publish the table in `docs/docs/performance.md` or a new `docs/docs/models.md`
   and update profile defaults only for measured winners.

### Phase 1 — Catalogue, profiles and config (no new dependency)

| Area | Suggested change |
| --- | --- |
| `resources.py` `LLM_FOOTPRINTS` | Add current tags with measured sizes/KV: `qwen3.5:0.8b/2b/4b/9b`, `granite4.2:3b/8b`, `gemma4:e4b` (QAT/plain), `gemma4:12b`, `ministral-3:3b/8b/14b`, `gpt-oss:20b`, optional `functiongemma:270m`. Clarify tag naming (`gemma4:e4b-it-qat` vs `gemma4:e4b`). |
| `profiles/` | Update `balanced`, `low-latency`, `german-office`, `gemma-local`, `quality-review`, `gemma-quality`, `digest` after eval gate; keep old ids stable for custom profiles. |
| `config.py` / `.env.example` | Add `CTRA_LLM_THINK` (`off`/`low`/`high`, default `off`) or per-profile `llm_think`; document `CTRA_LLM_NUM_CTX`; optionally `CTRA_LLM_SEED` for deterministic evals. |
| `llm/ollama.py` | Send `think` option; parse `message.thinking` separately if present; strip `<think>…</think>` from content before streaming/broadcast unless explicitly requested; preserve `TokenUsage`. |
| `engines.py::make_reasoner` / `runtime._build_reasoner` | Consider engine-aware factory (currently assumes Ollama); add future `openai-compatible` engine seam. |
| `schemas.py` | If adding engines: extend `llm_engine` Literal and profile schema; validate think/structured settings. |
| Dashboard | Model picker/suggestions from catalogue; show tag/quant and estimated footprint; copy no longer hard-codes Llama/Whisper; add a “thinking” toggle for assist profiles; label licenses. |
| Docs | Update `configuration.md`, `profiles.md`, `german.md`, README model table; link this analysis and the docs page. |
| Tests | Fake Ollama HTTP server tests for think field, `message.thinking`, inline `…`, malformed JSON, cancellation, fallback; catalog/footprint tests; no network/model downloads. |

### Phase 2 — Supporting local models

1. **Embeddings/search:** new `ctra/embeddings/` with an `Embedder` protocol;
   local ONNX/Ollama Qwen3-Embedding-0.6B default; optional hosted embedder;
   SQLite BLOB vectors or `sqlite-vec`; store model id/revision/dim; backfill
   job/CLI; search API + dashboard box; deterministic fake embedder in tests.
2. **Silero VAD:** optional ONNX pre-segmenter behind the segmenter seam; keep
   energy VAD for mock/tests; add fixtures (noise, quiet speech, silence) and
   latency/false-segment metrics.
3. **Diarization:** decide transcript speaker schema first; then optional
   post-process using pyannote Community-1 (accuracy) / sherpa-onnx (CPU);
   license attribution; tests with fake outputs, no audio/model downloads in CI.
4. **Reranker:** only if retrieval evals require it; Qwen3-Reranker-0.6B.

### Phase 3 — New STT/TTS engines behind existing protocols

- **STT:** optional `stt-qwen3-asr`/sherpa model entry for Qwen3-ASR 0.6B;
  benchmark Cohere Transcribe / Granite Speech 5.0 in assist profile; then
  Moonshine v2 at TRA-4 partials. Keep Whisper long-tail and Parakeet CPU.
- **TTS:** optional Piper engine as separate process/extra (GPL boundary,
  voice licensing); then Pocket TTS evaluation, Qwen3-TTS GPU profile;
  streaming speech chunks/Opus, barge-in, rate/pitch.
- **Runtime:** optional OpenAI-compatible reasoner for llama.cpp/LM Studio/
  vLLM; optional Apple Foundation Models macOS 27 adapter; never `auto`.

---

## 15. Suggested commands (examples to validate locally)

```bash
# Reasoning candidates (Ollama; sizes checked Dec 2026)
ollama pull qwen3.5:4b
ollama pull qwen3.5:2b
ollama pull granite4.2:3b
ollama pull gemma4:e4b
ollama pull ministral-3:3b
ollama pull qwen3.5:9b
ollama pull granite4.2:8b
ollama pull gemma4:12b
ollama pull gpt-oss:20b       # only if >=16 GB RAM/VRAM

# Quick smoke of CTRA's exact prompt shape via HTTP (streaming NDJSON)
curl -s http://127.0.0.1:11434/api/chat -d '{
  "model": "qwen3.5:4b",
  "stream": false,
  "options": {"temperature": 0.3, "num_ctx": 4096, "num_predict": 160},
  "messages": [
    {"role": "system", "content": "You are CTRA... Respond in at most 80 words..."},
    {"role": "user", "content": "Live transcript (oldest first):\n[0.0s] Bitte erstelle eine Aufgabe: Morgen Bericht senden.\n\nResponse language: de\n\nWhat matters now, and what should happen next?"}
  ]
}'

# Embedding candidate
ollama pull qwen3-embedding:0.6b
ollama pull embeddinggemma

# STT candidates to benchmark on the 500-clip catalog
make eval-asr                         # existing Whisper benchmark
make models-sherpa                    # current Parakeet TDT v3
# then add Qwen3-ASR 0.6B / Cohere Transcribe / Granite Speech 5.0 via new adapters

# TTS candidates
# Piper: pip install piper-tts (or invoke piper binary) + German voice e.g. de_DE-thorsten-high
# Pocket TTS: Python package/runtime; verify German voice licensing/consent for cloning repo
```

---

## 16. Risks and open questions

| Risk | Impact | Mitigation |
| --- | --- | --- |
| New model tags drift/rename | Profiles/catalog break or estimate wrong | Pin tags in built-ins; verify tag exists in `/api/tags`; update `LLM_FOOTPRINTS`; never auto-pull |
| Thinking tokens leak/consume budget | Slow/dead live loop; prose polluted | `think` default off; strip thought channel/tags; cap `num_predict`; tests |
| Small models invent actions or payloads | Bad notes/tasks | REA-7 evals; allowlist/validation in executor; confidence/format guard; prefer models with strong JSON/tool training |
| German quality overestimated from vendor claims | Regression in documented German scenario | Explicit DE fixtures incl. umlauts/compounds; measure WER/reasoning/actions; keep Granite/Ministral/Qwen candidates gated |
| Licences change per checkpoint/size | Redistribution risk | Per-tag licence register; avoid NC models; document CC-BY attribution; keep optional weights out of MIT tree |
| Memory blowups from huge contexts | Swap/OOM on 8–16 GB | Default `num_ctx=4096`; footprint calculator; quantized/QAT tags; warn before large downloads |
| PyTorch/GPU creep into base image | Loses small-install/CPU promise | Optional extras and sidecars only; mock/offline tests; keep fast default |
| Model churn / re-benchmark treadmill | Stale docs and defaults | Quarterly landscape refresh (like this doc); versioned evals; deprecate old profiles explicitly |
| Embedding drift or wrong prefixes | Silent search quality loss | Store model id/revision/dim/instruction; re-embed on change; test retrieval |
| Diarization/voice cloning privacy | Biometric/sensitive data concerns | Local-only; consent for cloning; document retention; off by default |
| Hosted model temptation | Breaks local-first promise | Off by default per-session toggle, visible badge, audit log, never `auto` |

**Open decisions for the maintainer:**

1. Is the live default allowed to move from `llama3.2:3b` to a 4B/Qwen3.5 or
   Granite 4.2 model, or should the 8 GB target keep `llama3.2:3b`/`qwen3.5:2b`
   as the default and make the 4B a `balanced` profile upgrade?
2. Does the product want thinking/reasoning modes at all in the live loop, or
   only in assist/review profiles?
3. Which action contract wins: fenced JSON (stable today) or native tool
   calling/structured outputs (needs adapter + eval)?
4. Is GPL-3.0 Piper as an optional external process acceptable? Is CC-BY-4.0
   attribution (Parakeet, pyannote Community-1, Pocket TTS) acceptable?
5. Should CTRA add an OpenAI-compatible reasoner engine to support
   llama.cpp/LM Studio/vLLM/Apple Foundation Models, or stay Ollama-only for now?
6. Is semantic search over past sessions a priority (justifying embeddings),
   and is a local default enough or is Go/hosted embedding quality needed?
7. Should diarization be post-session only, or live speaker-turn streaming?
8. Which machine is the primary target for the next default: the current 24 GB
   M3 dev machine, or the documented 8–16 GB CPU-only user?

---

## 17. Sources

All web sources were checked on 14 Dec 2026 unless noted; vendor benchmark
claims are not independently verified by CTRA.

**Repository / local baseline**

- This repository: `README.md`, `docs/docs/configuration.md`,
  `docs/docs/profiles.md`, `docs/docs/german.md`, `docs/docs/intro.md`,
  `services/core/src/ctra/asr/catalog.py`, `asr/`, `llm/ollama.py`,
  `llm/base.py`, `llm/parse.py`, `runtime.py`, `schemas.py`, `resources.py`,
  `profiles/`, `actions.py`, `config.py`, `.env.example`.
- Companion analyses: `STT_ANALYSIS.md`, `TTS_ANALYSIS.md`,
  `OPENCODE_GO_ANALYSIS.md`, `HARDWARE_ANALYSIS.md`, `roadmap/03-reasoning.md`.

**Reasoning / LLM**

- Ollama library: <https://ollama.com/library/qwen3.5> (tags, sizes, 256K,
  0.8b–122b, vision/tools/thinking, 201 languages, benchmarks);
  <https://ollama.com/library/gemma4> (tags, sizes, E2B/E4B/12B/26B/31B,
  context, benchmarks, audio input, licence via Google Apache 2.0 pages);
  <https://ollama.com/library/granite4.2> (3b/8b/30b, Apache 2.0, German
  supported languages, thinking/tool calling/JSON, 128K);
  <https://ollama.com/library/ministral-3> (3b/8b/14b, 256K, Apache 2.0,
  German listed, vision/tools/JSON); <https://ollama.com/library/gpt-oss>
  (20b/120b, Apache 2.0, MXFP4, 128K, tools/thinking);
  <https://ollama.com/library/qwen3> (legacy comparison);
  <https://ollama.com/library/functiongemma> (270m, 301MB, 32K, BFCL numbers).
- Qwen small-series release coverage: Artificial Analysis
  <https://artificialanalysis.ai/articles/qwen3-5-small-models>,
  <https://awesomeagents.ai/news/qwen-3-5-small-models-series>,
  <https://computertech.co/qwen-3-5-review>, Hugging Face
  `Qwen/Qwen3.5-0.8B`, `-2B`, `-4B`, `-9B` model cards (Apache 2.0).
- RAGSuite, “Best local LLMs for German: open models compared” (5 Nov / updated
  13 Nov 2026): <https://ragsuite.de/en/guides/best-local-llm-german> —
  licences/context/sizes for Apertus, EuroLLM, Gemma 4, gpt-oss, Granite 4.2,
  Llama 3.3/4 (EU clause), Ministral 3, Mistral Small 4, Phi-4, Qwen3.8,
  Teuken-7B; VRAM planning.
- IBM Research, “Granite 4.2 brings native reasoning to enterprise agents”:
  <https://research.ibm.com/blog/introducing-granite-4-2>; Hugging Face
  Granite 4.2 blog: <https://huggingface.co/blog/ibm-granite/granite-4-2>;
  model card <https://huggingface.co/ibm-granite/granite-4.2-8b>.
- Mistral, “Mistral 3” (2 Dec 2025): <https://mistral.ai/news/mistral-3>;
  “Mistral Small 4” (16 Mar 2026): <https://mistral.ai/news/mistral-small-4>;
  Ministral 3 14B card:
  <https://huggingface.co/mistralai/Ministral-3-14B-Instruct-2512>.
- Gemma 4 licence (Apache 2.0): <https://ai.google.dev/gemma/apache_2>;
  Gemma 4 31B card: <https://huggingface.co/google/gemma-4-31B-it>.
- Qwen3.8 27B card: <https://huggingface.co/Qwen/Qwen3.8-27B>; Qwen3.8 repo:
  <https://github.com/QwenLM/Qwen3.8>.
- EuroLLM-22B card: <https://huggingface.co/utter-project/EuroLLM-22B-Instruct-2512>;
  EuroLLM blog: <https://huggingface.co/blog/eurollm-team/eurollm-22b>;
  Apertus-8B card: <https://huggingface.co/swiss-ai/Apertus-8B-Instruct-2509>;
  Teuken commercial v0.4:
  <https://huggingface.co/openGPT-X/Teuken-7B-instruct-commercial-v0.4>;
  Teuken v0.6: <https://huggingface.co/openGPT-X/Teuken-7B-instruct-v0.6>;
  Phi-4 card: <https://huggingface.co/microsoft/phi-4>;
  gpt-oss-20b: <https://huggingface.co/openai/gpt-oss-20b>;
  Llama 3.3/4 cards:
  <https://github.com/meta-llama/llama-models/blob/main/models/llama3_3/MODEL_CARD.md>,
  <https://github.com/meta-llama/llama-models/blob/main/models/llama4/MODEL_CARD.md>.
- Local LLM benchmarks/coverage: Sitepoint “Best Local LLM Models 2026”
  <https://www.sitepoint.com/best-local-llm-models-2026/>;
  vdf.ai “Best Small Language Models (2026)”
  <https://vdf.ai/blog/best-small-language-models>;
  rag/benchmark roundups cited above.
- Runtimes: Ollama MLX preview <https://ollama.com/blog/mlx>; Ollama 0.19 MLX
  analysis <https://contracollective.com/blog/ollama-0-19-mlx-backend-apple-silicon-decode-throughput-2026>;
  llama.cpp <https://github.com/ggml-org/llama.cpp>; MLX
  <https://github.com/ml-explore/mlx>; Apple Foundation Models
  <https://developer.apple.com/documentation/foundationmodels>,
  Python SDK <https://github.com/apple/python-apple-fm-sdk>, tested `fm` guide
  <https://github.com/emiluzelac/on-device-apple-foundation-model>.

**Embeddings / rerankers**

- WZ-IT, “Best Embedding Models for German in 2026: BGE-M3, Qwen3-Embedding
  and E5 Compared” (16 Sep, updated 12 Oct 2026):
  <https://wz-it.com/en/blog/best-embedding-models-german> — model cards,
  licences, dimensions/contexts, MMTEB and MIRACL German scores, serving notes.
- Ollama Qwen3-Embedding <https://ollama.com/library/qwen3-embedding>;
  EmbeddingGemma <https://ollama.com/library/embeddinggemma>.
- Qwen3-Embedding repo <https://github.com/QwenLM/Qwen3-Embedding>;
  Qwen3-Reranker card
  <https://huggingface.co/Qwen/Qwen3-Reranker-0.6B>; reranker comparison
  <https://reranker.uk/guides/compare-rerankers>.
- EmbeddingGemma 2 card <https://huggingface.co/google/embeddinggemma-2>;
  Granite Embedding R2 card
  <https://huggingface.co/ibm-granite/granite-embedding-311m-multilingual-r2>;
  BGE-M3 <https://huggingface.co/BAAI/bge-m3>;
  multilingual-e5 <https://huggingface.co/intfloat/multilingual-e5-large-instruct>;
  Jina German card <https://huggingface.co/jinaai/jina-embeddings-v2-base-de>.

**VAD / diarization**

- Silero VAD <https://github.com/snakers4/silero-vad>; 2026 performance/versions
  <https://cekura.ai/blogs/what-is-silero-vad>;
  sherpa-onnx VAD v6 issue <https://github.com/k2-fsa/sherpa-onnx/issues/2748>;
  WEBRTC/TEN alternatives discussed in VAD roundups.
- pyannote “Top 7 Speaker Diarization APIs and Models in 2026” (14 Dec 2026):
  <https://www.pyannote.ai/blog/top-7-speaker-diarization-apis-and-models-in-2026>;
  Community-1 card
  <https://huggingface.co/pyannote/speaker-diarization-community-1>;
  pyannote.audio <https://github.com/pyannote/pyannote-audio>;
  NVIDIA Sortformer cards
  <https://huggingface.co/nvidia/diar_sortformer_4spk-v1>,
  <https://huggingface.co/nvidia/diar_streaming_sortformer_4spk-v2>;
  sherpa-onnx speaker diarization
  <https://k2-fsa.github.io/sherpa/onnx/speaker-diarization/index.html>;
  DiariZen review/benchmark <https://arxiv.org/html/2509.26177v1>,
  <https://voicearena.com/diarization-bench>, <https://diarist.dev/models>.

**STT (2026 refresh)**

- Micdrop, “Best Open Source Speech to Text Models in 2026: 10 Ranked”
  (5 Nov, updated 8 Dec 2026):
  <https://micdrop.dev/blog/top-open-source-speech-to-text-models> — Open ASR
  Leaderboard Nov 2026 numbers, licences, runtimes, language/hardware details.
- AssemblyAI, “Best open-source speech-to-text models for voice applications
  in 2026” (19 Nov 2026):
  <https://www.assemblyai.com/blog/top-open-source-stt-options-for-voice-applications>.
- Qwen3-ASR <https://github.com/QwenLM/Qwen3-ASR>;
  Cohere Transcribe card
  <https://huggingface.co/CohereLabs/cohere-transcribe-03-2026>;
  Granite Speech 5.0 card
  <https://huggingface.co/ibm-granite/granite-speech-5.0-2b>;
  Moonshine <https://github.com/moonshine-ai/moonshine>;
  Nemotron 3.5 Transcribe card
  <https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B>;
  Nemotron Speech Streaming cards
  <https://huggingface.co/nvidia/nemotron-speech-streaming-en-0.6b>,
  <https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b>;
  Voxtral Realtime card
  <https://huggingface.co/mistralai/Voxtral-Mini-4B-Realtime-2602>;
  Kyutai <https://github.com/kyutai-labs/delayed-streams-modeling>;
  Distil-Whisper <https://huggingface.co/distil-whisper/distil-large-v3.5>;
  Canary-Qwen <https://huggingface.co/nvidia/canary-qwen-2.5b>;
  Omnilingual ASR <https://github.com/facebookresearch/omnilingual-asr>;
  VibeVoice-ASR <https://huggingface.co/microsoft/VibeVoice-ASR>;
  Open ASR Leaderboard
  <https://huggingface.co/spaces/hf-audio/open_asr_leaderboard>.

**TTS (2026 refresh)**

- Micdrop, “Best Open Source Text to Speech Models in 2026: 10 Ranked”
  (27 Oct 2026): <https://micdrop.dev/blog/top-open-source-text-to-speech-models>
  — latency/licence/language comparisons, M2 measurements, Artificial Analysis
  Elo, archived/NC notes.
- Artificial Analysis TTS leaderboard
  <https://artificialanalysis.ai/text-to-speech/leaderboard>;
  Picovoice on-device TTS benchmark
  <https://picovoice.ai/blog/on-device-tts>.
- Piper <https://github.com/OHF-Voice/piper1-gpl>; Pocket TTS
  <https://github.com/kyutai-labs/pocket-tts>;
  Phonon <https://huggingface.co/gradium/phonon-31m-en>;
  Kokoro <https://huggingface.co/hexgrad/Kokoro-82M>;
  Qwen3-TTS <https://github.com/QwenLM/Qwen3-TTS>;
  Chatterbox <https://github.com/resemble-ai/chatterbox>;
  CosyVoice 3 <https://huggingface.co/FunAudioLLM/Fun-CosyVoice3-0.5B-2512>;
  MOSS-TTS <https://github.com/OpenMOSS/MOSS-TTS>;
  Ming-3.0-tts <https://huggingface.co/inclusionAI/Ming-3.0-tts-0.5B>;
  Magpie TTS <https://huggingface.co/nvidia/magpie_tts_multilingual_357m>;
  NeuTTS <https://github.com/neuphonic/neutts>;
  Supertonic 3 <https://huggingface.co/Supertone/supertonic-3> (archived);
  Coqui XTTS v2 <https://huggingface.co/coqui/XTTS-v2>;
  MIT/OpenRAIL licence notes from Cartesia/Cekura/Micdrop roundups.

**Hosted / cloud**

- `OPENCODE_GO_ANALYSIS.md` and its sources:
  <https://opencode.ai/docs/console/go/>,
  <https://opencode.ai/docs/console/api/inference/>,
  <https://opencode.ai/docs/console/api/models/>; live catalogue snapshot 13
  Dec 2026; AssemblyAI/Deepgram/ElevenLabs/Cartesia/Mistral/OpenAI model and
  pricing pages as cited in the STT/TTS analyses; EU provider comparison
  <https://wz-it.com/en/blog/european-llm-api-comparison/>.

**Methodology / evidence note**

- Vendor model cards, Ollama library pages and roundup articles are secondary
  sources; benchmark numbers come from different board versions and hardware.
  The Open ASR Leaderboard changed methodology on 2 Nov 2026, so old model-card
  WERs are not directly comparable. Local CTRA measurements in this repo
  (`HARDWARE_ANALYSIS.md`, `STT_ANALYSIS.md`, `TTS_ANALYSIS.md`) use one M3
  MacBook Air (24 GB) and single/limited clips; they justify experiments, not
  universal claims. Re-run CTRA's own evals before changing defaults.
