# CTRA — Text-to-Speech Options Analysis

**Date:** 12 Dec 2026
**Scope:** Alternatives to the current TTS implementation (`say` / `espeak-ng` / `mock`)
**Question:** Are there other ways of doing TTS than what we have implemented?

> **Update (14 Dec 2026):** see [`MODEL_OPTIONS_ANALYSIS.md`](./MODEL_OPTIONS_ANALYSIS.md)
> §9 and the docs page [`docs/docs/model-options.md`](./docs/docs/model-options.md)
> for the refreshed 2026 TTS landscape (Pocket TTS, Qwen3-TTS, Ming-3.0-tts,
> Chatterbox V3, Magpie; Supertonic 3 archived Sep 2026; NC/licence notes).

---

## 1. Bottom line

**Yes — there are four materially different families of alternatives**, and CTRA is
currently using the weakest one that still qualifies as "real speech":

| Family | What it is | Fit for CTRA |
| --- | --- | --- |
| **OS-native synthesis** *(today)* | `say`, `espeak-ng` as one-shot subprocesses | ✅ already there, ❌ robotic on Linux, weak on Docker |
| **Local neural TTS** | Piper, Kokoro, Supertonic, Qwen3-TTS, CosyVoice | ✅✅ **best fit** — keeps the local-first promise, big quality jump |
| **Browser-native synthesis** | `window.speechSynthesis` (Web Speech API) | ⚠️ zero install, but voices/privacy vary and the server can't own the audio |
| **Hosted cloud TTS** | ElevenLabs, Cartesia, OpenAI, Deepgram, Google, Azure | ❌ breaks the local-first default; only as explicit opt-in |

There is also a fifth, research-level option already tracked in the roadmap:
**unified speech models** (LFM3-Audio-2B, Qwen3-Omni, Moshi) that replace the whole
Whisper → LLM → TTS chain with one model.

**Recommendation in one line:** keep the current interface, add **Piper** as the
first neural engine (CPU, ONNX, German, Docker-friendly), add **sentence-level
pipelining** immediately, then evaluate **Supertonic 3** (31 languages, ONNX) or
**Kokoro** for quality, and treat cloud + unified models as opt-in tiers.

---

## 2. What is implemented today (the baseline to beat)

### 2.1 Mechanism

| Layer | Implementation |
| --- | --- |
| Engines | `say` (macOS), `espeak-ng`/`espeak` (Linux/BSD), `mock` (deterministic tones) |
| Detection | `auto` probes `say` → `espeak-ng` → `espeak` → `mock` (`engines.py:133-161`) |
| Synthesis | one subprocess per reply, writes a temp WAV, reads it back, deletes it |
| Format | 22.05 kHz, 16-bit mono PCM WAV (`say` forces `LEI16@22050`) |
| Delivery | `speech.start` → `speech.final` with a **single base64 WAV** over the WebSocket |
| Controls | `control.speak`, `control.stop_speech`, `control.update_settings`, `POST /api/sessions/{id}/speak` |
| Cancellation | generation counter; stale results discarded; one retry, then degrade to mock |
| Text handling | whitespace-flattened, truncated at `CTRA_TTS_MAX_CHARS` (600), language inferred from session/utterance |
| Extras | no SSML, no rate/pitch, no streaming, no barge-in, no voice cloning |

Relevant files:

- `services/core/src/ctra/tts/base.py` — `SpeechSynthesizer` protocol, `Speech`, `Voice`
- `services/core/src/ctra/tts/{say,espeak,mock}.py` — the three adapters
- `services/core/src/ctra/engines.py` — detection + factory
- `services/core/src/ctra/runtime.py:400-560` — queue, generation, broadcast
- `services/core/src/ctra/schemas.py:130` — `Literal["auto","say","espeak","mock"]`
- `services/core/src/ctra/resources.py:541` — hard-coded `tts_engines` catalog
- `docs/docs/voice.md` — user-facing contract and scenarios

### 2.2 Honest assessment

**Strengths:** zero model download, zero GPU, low tens-of-milliseconds process startup, works offline,
trivially testable, no new dependencies, and the protocol/mock design is clean.

**Weaknesses:**

1. **Quality.** `espeak-ng` is formant synthesis — intelligible but unmistakably
   robotic. This is the default on Linux, in Docker, and on every CI/demo box.
2. **`say` leaves quality on the table.** macOS ships *Enhanced/Premium* and Siri
   voices; `say -v '?'` lists what is installed, but the default voice is the old
   compact one. CTRA exposes voices but never nudges the user toward the good ones.
3. **No prosody control.** No rate, pitch, pauses, emphasis, or SSML.
4. **One WAV per reply.** No first-sentence playback; a 600-character reply is
   synthesized in full before any audio exists. At 22.05 kHz/16-bit that is
   ~44 kB/s, base64-inflated by 33 % on the WebSocket.
5. **No barge-in.** Cancellation is explicit (new reply / Stop / Voice off), so a
   user who starts talking over the reply hears themselves and the reply together.
6. **Docker story is muddled.** `docs/docs/voice.md:271-273` says the container
   has no voice and reports `mock`, but `services/core/Dockerfile:21-23` *does*
   install `espeak-ng`, and `docs/docs/docker.md` correctly says so. The voice doc
   is stale — worth fixing regardless of which engine wins.

---

## 3. Constraints any alternative must satisfy

These come from the repo's own decisions (`docs/docs/adr/local-first.md`, the
`README`, the test strategy), and they are what filter the option space:

1. **Local by default.** No silent outbound network calls; speech text is
   conversation content and is the most sensitive payload in the system.
2. **Offline, deterministic tests.** The suite must not download models or need an
   audio device. Whatever ships needs a mock/stub path.
3. **CPU-only must work.** The analysis machine has an M3/24 GB, but the stated
   target is 8–16 GB without a discrete GPU (`HARDWARE_ANALYSIS.md`).
4. **Small base install.** Base deps are FastAPI, uvicorn, Pydantic, numpy, httpx.
   PyTorch in the base image would be a ~2 GB regression.
5. **Cross-platform.** macOS for dev, Linux/Docker for deploy, Windows is a
   nice-to-have.
6. **German is first-class.** Language matching is a documented scenario and
   `docs/docs/german.md` exists. A German-less engine is a downgrade.
7. **Protocol compatibility.** `speech.final` consumers (dashboard, e2e stubs,
   replay) expect `audio/*` base64 today; streaming requires a versioned change.
8. **MIT-compatible licensing.** The project is MIT; GPL/NC weights need care.

---

## 4. Alternative family A — better OS-native synthesis

Same architecture, better voices and control. Cheapest possible improvement.

| Platform | Option | Gains | Costs |
| --- | --- | --- | --- |
| macOS | `say` with **Enhanced/Premium** voices | Large quality jump, zero code | User must download voices in System Settings |
| macOS | `say -r` rate, `[[pbas 50]]`-style embedded commands (limited) | Pacing control | Non-portable, weakly documented |
| macOS | **AVSpeechSynthesizer** via a small Swift helper | Neural/Siri-class voices, Personal Voice, word-boundary callbacks, live rate | Native helper binary, code-signing, private-ish APIs for Siri voices |
| macOS | `siri-tts-cli` / private frameworks | Best-in-class Apple voices | Undocumented, breaks across OS releases — **do not ship** |
| Windows | SAPI5 / WinRT `SpeechSynthesizer` (OneCore voices) | Native, decent quality | New platform code; `pyttsx3` is the easy wrapper |
| Linux | `festival` | Unit selection, more natural than espeak | Dated, large, awkward voices |
| Linux | `pico2wave` (SVox) | Slightly smoother than espeak | Archived upstream, few languages |
| Linux | **RHVoice** | Noticeably better than espeak for supported languages | Limited language set, packaging friction |
| Linux | Speech Dispatcher (`spd-say`) | Queue/priority abstraction, SSDP integration | Extra daemon; quality still depends on backend |

**Verdict:** worth doing the *cheap* half now — surface installed enhanced voices,
add `rate`/`pitch` to the request, and fix the Docker doc. A native
`AVSpeechSynthesizer` helper is a real option but is a macOS-only side project.

---

## 5. Alternative family B — local neural TTS

This is where the actual quality upgrade lives. All of these can sit behind the
existing `SpeechSynthesizer` protocol without touching the runtime.

### 5.1 CPU-first, ONNX, no PyTorch (best architectural fit)

| Engine | Size | Languages | Quality | License | Notes |
| --- | --- | --- | --- | --- | --- |
| **Piper** (OHF / `piper1-gpl`) | ~20–60 MB per voice | 40+ locales, **German included** | Good, natural-ish, flat prosody | **Engine GPL-3.0**, per-voice licenses | The Home Assistant voice engine. Extremely fast on CPU (~real-time ×10–50), sub-500 ms first audio, runs on a Raspberry Pi. No cloning. |
| **Supertonic 3** (Supertone) | 99 M params, ~400 MB ONNX | **31 languages incl. German** | Strong for its size | Code MIT, **weights OpenRAIL-M** | On-device ONNX Runtime, CPU-only, one model for all languages, no per-language adapters. Very new (2026) — benchmark before trusting. |
| **Kokoro-82M** (hexgrad) | 82 M, ~90–330 MB depending on quantization | 8 languages / 54 voices (v1.0) | Best-in-class for English; **German not officially in v1.0** | **Apache 2.0** (code + weights) | The most-downloaded open TTS model. Whole-sentence synthesis → ~0.9–1.3 s first audio on an M2. Author notes it is weak on very short utterances. |
| **MeloTTS** (MyShell) | ~50–200 MB | EN/ES/FR/ZH/JP/KR — **no German** | Decent, fast on CPU | MIT | Good if German stops mattering; otherwise a downgrade. |
| **Pocket TTS / Phonon** (emerging) | 31–100 M | ~6 languages | Very low latency (30–430 ms first audio on laptop CPU) | Varies | Appeared in 2026 benchmarks; maturity and German coverage unverified — watch, don't adopt yet. |

**Why Piper is the strongest first addition:** it is the only option that is
simultaneously CPU-fast, German-capable, ONNX-only, deployable inside the slim
Docker image, and already a subprocess-shaped tool (matching the current adapter
pattern). It also removes the "Linux/Docker sounds robotic" problem without adding
PyTorch to the base install.

**Caveat to respect:** `piper1-gpl` is **GPL-3.0**. Keeping it as an *optional
extra that invokes a separate process* mirrors what CTRA already does with `say`
and `espeak`, and keeps the MIT core clean — but do not vendor the source, and
document the license boundary. Individual Piper voices carry their own licenses.

### 5.2 GPU-class, higher quality / cloning / streaming

| Engine | Params | Languages | Cloning | Streaming | License | Fit |
| --- | --- | --- | --- | --- | --- | --- |
| **Qwen3-TTS** (Alibaba, Jan 2026) | 0.6 B / 1.7 B | 10 incl. **German** | Yes | ✅ native, 12 Hz tokenizer | **Apache 2.0** | Best "modern" candidate; 3–6 GB VRAM, needs PyTorch. Voice-design prompts. |
| **CosyVoice 2/3** (Alibaba) | ~0.5 B | Multilingual incl. German | Yes | ✅ ~150 ms | Apache 2.0 | Strong multilingual streaming; GPU. |
| **Chatterbox** (Resemble) | 0.35–0.5 B | 23+ (Multilingual V3) | Yes | Flash/Turbo variants | MIT | **Retired Aug 2026**, unmaintained; every output carries an inaudible Perth watermark. |
| **Orpheus** (Canopy) | 3 B (Llama-3.2 based) | English | Limited | ✅ | Apache 2.0 | Emotive tags `[laugh]`, `[sigh]`; heavy, English-only. |
| **Zonos** (Zyphra) | ~1.6 B | EN/JA/ZH/FR/**DE** | Yes | ✅ | Apache 2.0 | Good German support, GPU. |
| **XTTS v2** (Coqui) | ~0.5 B | 17 incl. German | Yes (6 s reference) | Partial | **CPML — non-commercial** | Great cloning, but the license blocks commercial use; Coqui is defunct. |
| **F5-TTS** | ~0.3 B | Multilingual | Yes | Partial | Code MIT, **weights CC-BY-NC** | Research-only in practice. |
| **Bark** (Suno) | ~1 B | 13 incl. German | Prompt-based | ❌ slow | MIT | Expressive but slow and unstable; not a production engine. |
| **Dia** (Nari Labs) | 1.6 B | English | No | Partial | Apache 2.0 | Dialogue/emotion, not narration. English only. |
| **StyleTTS 2** | ~0.1 B | English-centric | Yes | Partial | Code MIT, **weights restricted** | Excellent quality, licensing maze. |
| **Magpie TTS Multilingual** (NVIDIA) | — | Multilingual | No | ✅ | NVIDIA Open Model License | Top open-weight quality score (1064 Elo) but NeMo/GPU stack. |

**Verdict:** GPU engines are the right *profile* for a workstation-class install,
not the default. Qwen3-TTS 0.6 B is the one worth prototyping first if we want
modern quality plus German plus streaming under a clean Apache 2.0 license.

---

## 6. Alternative family C — browser-native synthesis

The dashboard already has a Web Audio graph and an AudioWorklet. `window.speechSynthesis`
would move synthesis to the client entirely.

**What it buys**

- Zero install, zero server CPU, zero model download, instant start.
- Uses whatever the OS has — on macOS that includes the good neural voices.
- Natural fit for the "one WAV, every tab plays it" problem: each tab just speaks.
- `rate`, `pitch`, `volume`, `lang`, word-boundary and end events.

**What it costs**

- **Voice inventory is a browser×OS matrix**, not a controlled list. Chrome on
  Linux frequently exposes only `espeak`; headless Chromium is silent.
- **Privacy is not guaranteed.** Chrome exposes some *network* voices (the
  "Google …" ones) that send the utterance text to Google. That contradicts the
  local-first ADR unless we filter to `voice.localService === true` — which is
  exactly the kind of subtle trap worth avoiding.
- **The server cannot own the audio.** No server-side replay, no cross-client
  consistency, no WAV for export, no deterministic e2e assertion unless stubbed.
- **German quality depends on the user's OS**, so the documented German scenario
  becomes machine-dependent.

**Verdict:** a legitimate *fallback mode* ("use my device's voice"), not the
default. If adopted, gate it on `localService === true`, label it clearly, and keep
the server path for replay/export.

---

## 7. Alternative family D — hosted cloud TTS

Cheapest path to excellent quality and sub-300 ms streaming, at the cost of the
project's core privacy promise. Only viable as an explicit, per-session opt-in.

| Provider / model | Strength | Reported first audio | Languages | ~Price / 1 M chars |
| --- | --- | --- | --- | --- |
| ElevenLabs (Flash v2.5 / v4) | Voice library, expressiveness | ~75–195 ms | 70–90+ | ~$40 |
| Cartesia Sonic 3.6 | Low latency, timestamps | ~270–282 ms | 44 | ~$50 |
| Deepgram Aura-2 | STT vendor pairing | ~126–299 ms | 7 (incl. German) | ~$30 |
| Inworld TTS-2 Flash | Fastest measured | ~45–81 ms | 200+ locales | ~$15 |
| OpenAI `gpt-4o-mini-tts` | Prompt-steered delivery | ~690 ms–3.9 s P95 | Whisper's list | ~$15 |
| Google Chirp 3 HD | SSML, 75+ languages | ~730 ms | 75+ | ~$30 |
| Azure Neural | Enterprise controls, SSML | ~200–500 ms | 140+ | ~$15–16 |
| Amazon Polly (Generative) | AWS integration | ~300 ms+ | 40+ | ~$16–100 |

Latency numbers are vendor or third-party benchmark figures (Coval / Artificial
Analysis, late 2026) and vary by region and network; treat them as ranges.

**Cost reality check for CTRA:** replies are capped at 600 characters, so 1 M
characters ≈ 3,000 replies. Even the expensive providers cost fractions of a cent
per reply. The blocker is **not money — it is the outbound text**.

**If we ever add it:** separate provider key config, a per-session "cloud voice"
toggle that is off by default, redaction of names/numbers, an audit log entry, and
a visible badge in the UI. Never an `auto` fallback.

---

## 8. Alternative family E — unified / speech-to-speech models

| Model | What it replaces | Languages | Notes |
| --- | --- | --- | --- |
| **LFM3-Audio-2B** (Liquid AI) | Whisper + LLM + TTS | 18 speech langs incl. German | Already tracked as **TRA-9**. 16 kHz streaming encoder in, text/tool-calls/24 kHz speech out. Voice chat + reasoning are English-only today; model card discourages complex multi-step reasoning. GGUF, 4-bit MLX, ONNX exist. |
| **Qwen3-Omni** | STT + LLM + TTS | Multilingual | Apache 2.0, speech output; heavier. |
| **Moshi** (Kyutai) | Full-duplex voice loop | EN/FR | CC-BY 4.0, ~7 B; true simultaneous listen/speak — the only option that solves barge-in architecturally. |
| **GPT-Realtime / Gemini Live** | Whole loop | Many | Cloud, full-duplex, best turn-taking, zero locality. |

**Verdict:** strategically interesting, not an implementation shortcut. Keep TRA-9
as-is: benchmark WER/latency on the TRA-3 fixtures first, and do not let a unified
model replace the deterministic tool-call contract until it matches it.

---

## 9. Alternative family F — architecture, not engines

These change *how* speech is produced/delivered and often matter more than the
model choice.

1. **Sentence-level pipelining (highest value / lowest cost).** The reasoner
   already streams tokens. Split the reply into sentences, synthesize sentence 1
   while sentence 2 is still generating, and queue them client-side. First audio
   drops from "full reply" to "first sentence" with **no protocol change** — just
   multiple `speech.final` events (or a new `speech.segment` with `seq`/`final`).
2. **Chunked streaming protocol.** Add `speech.chunk` (`seq`, `mime`, `audio`,
   `final`) and let the client feed an `AudioWorklet` ring buffer. Enables true
   low-latency output from Piper/CosyVoice/Qwen3-TTS. Requires a versioned protocol
   change and client queue/underrun handling.
3. **Opus instead of WAV.** `audio/ogg; codecs=opus` cuts payload ~10× versus
   base64 PCM. The `Speech.mime` field already exists for this.
4. **Acoustic barge-in.** `getUserMedia` already enables `echoCancellation`; add a
   client VAD that sends `control.stop_speech` when the user speaks over playback.
   Works with any engine.
5. **Prosody/SSML layer.** `rate`, `pitch`, `volume`, pause insertion. `say` has
   `-r`; espeak has `-s`/`-p`; neural engines have native controls. Cheap win.
6. **Cached phrasebook.** Fixed UI confirmations ("Task created", "Stopped") can be
   pre-synthesized once per voice and replayed bit-exactly — removes latency and
   makes receipts deterministic in tests.
7. **Voice cloning (deliberate non-goal for now).** Personal Voice / XTTS /
   Chatterbox are technically available, but cloning a user's voice from their own
   microphone data is a consent and biometric-data problem, not a TTS problem.

---

## 10. Fit matrix

Scored against CTRA's constraints (5 = best).

| Option | Local-first | Offline tests | German | CPU-only | Install weight | Quality | Latency | Streaming | License | Overall |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `say` + enhanced voices | 5 | 5 | 4 | 5 | 5 | 3 | 4 | 1 | 5 | **4.0** |
| `espeak-ng` (today) | 5 | 5 | 4 | 5 | 5 | 1 | 5 | 1 | 5 | 3.5 |
| **Piper** | 5 | 4 | 5 | 5 | 4 | 3 | 5 | 3 | 3 (GPL engine) | **4.2** |
| **Supertonic 3** | 5 | 4 | 5 | 5 | 4 | 4 | 4 | 3 | 4 (OpenRAIL-M) | **4.1** |
| Kokoro | 5 | 4 | 2 | 5 | 4 | 4 | 3 | 2 | 5 | 3.6 |
| Qwen3-TTS 0.6 B | 5 | 3 | 5 | 2 | 2 | 5 | 4 | 5 | 5 | 4.0 |
| CosyVoice 2/3 | 5 | 3 | 4 | 2 | 2 | 5 | 5 | 5 | 5 | 3.9 |
| Chatterbox | 5 | 3 | 4 | 2 | 3 | 4 | 4 | 4 | 4 | 3.6 |
| XTTS v2 | 5 | 3 | 4 | 2 | 2 | 4 | 3 | 2 | 1 | 2.9 |
| Browser Web Speech | 3 | 2 | 3 | 5 | 5 | 3 | 5 | 1 | 5 | 3.5 |
| Cloud (ElevenLabs etc.) | 1 | 1 | 5 | 5 | 5 | 5 | 5 | 5 | 4 | 3.5 |
| LFM3-Audio / Moshi | 5 | 2 | 3 | 2 | 1 | 4 | 4 | 5 | 4 | 3.1 |

"German 4" for `say`/`espeak` means the language exists but quality is
voice-dependent; "Streaming 1" means one WAV per reply.

---

## 11. Recommendation

### Do now (small, no new dependencies)

1. **Fix the stale Docker note** in `docs/docs/voice.md:271-273` — the image ships
   `espeak-ng`, so the container speaks. This is a correctness bug in the docs.
2. **Expose `rate` and `pitch`** in the speak request and session settings; map to
   `say -r` and `espeak -s/-p`. Add them to the protocol doc and the settings panel.
3. **Prefer enhanced macOS voices** when a language is matched (rank premium >
   enhanced > compact from `say -v '?'`), and add one line to the docs on how to
   download them.
4. **Split long replies into sentences** and synthesize them in order. This is the
   single biggest perceived-latency improvement and needs no engine change.

### Do next (the real quality step)

5. **Add Piper as an optional engine** (`pip install ctra-core[tts-piper]` or a
   Docker arg). New file `services/core/src/ctra/tts/piper.py` implementing the same
   `SpeechSynthesizer` protocol; one subprocess per synthesis; voices from
   `piper --list-voices` mapped to `Voice(name, language)`. Keep it as a separate
   process to respect GPL-3.0. Extend:
   - `engines.py::_detect_tts` candidate list and `make_speech_synthesizer`
   - `schemas.py:130` `Literal`
   - `resources.py:541` `tts_engines`
   - `config.py` (`CTRA_TTS_MODEL_DIR`, maybe `CTRA_TTS_PIPER_VOICE`)
   - `tests/test_tts.py` with a fake `piper` binary, mirroring the existing
     `say`/`espeak` monkeypatch tests
6. **Benchmark on this repo's hardware** with the existing 20.8 s harness:
   time-to-first-audio, RTF, peak RSS, installed size, and a blind German listen
   test against `say`/`espeak`. Add the numbers to a report like
   `HARDWARE_ANALYSIS.md`.

### Do later (protocol / higher tiers)

7. **`speech.chunk` streaming + Opus** behind a protocol version bump, with an
   `AudioWorklet` queue and explicit underrun/cancel semantics. Keep `speech.final`
   with the full WAV for replay/export compatibility.
8. **Optional `tts-neural` extra**: Supertonic 3 first (31 languages, ONNX, CPU),
   Kokoro if the product becomes English-first. Review OpenRAIL-M before shipping.
9. **Optional GPU profile**: Qwen3-TTS 0.6 B (Apache 2.0, German, native streaming)
   or CosyVoice for users who have the hardware; selected via env, never `auto`.
10. **Re-evaluate TRA-9** (LFM3-Audio) only after 6 and 7 produce latency numbers.

### Explicitly do not

- Put PyTorch or a 2 GB model in the base install.
- Vendor GPL code or NC weights (XTTS, F5, StyleTTS 2 voices) into the MIT tree.
- Use Apple Siri voices through private frameworks.
- Make any cloud provider an `auto` fallback, or send transcript text anywhere
  without a per-session, off-by-default opt-in.
- Rely on browser voices for audio the server must replay, export, or fan out
  deterministically.

---

## 12. Risks and open questions

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Piper GPL engine | License ambiguity for MIT distribution | Separate process + optional extra; document; don't vendor |
| Supertonic OpenRAIL-M | Use restrictions on the weights | Legal read before shipping; keep optional |
| Neural engine cold start | 1–3 s first reply after boot | Keep `say`/`espeak` as sub-second fallback; warm up on boot |
| Model downloads on first run | Breaks "offline tests", disk pressure (16 GB free) | Explicit `make tts-model` step; never in CI; check free space |
| German coverage gaps (Kokoro, MeloTTS) | Regression in a documented scenario | Gate engine choice on language support |
| Streaming protocol change | Dashboard + e2e + replay regressions | Version the event, keep `speech.final` as the compatibility path |
| Browser voice privacy | Text sent to Google via network voices | Only if we adopt Web Speech; filter `localService === true` |
| Benchmark claims from vendors | Misleading latency/quality | Measure locally on the 20.8 s clip; blind listen test |

**Open decisions for the maintainer:**

1. Is a GPL-3.0 *optional* engine acceptable, or must everything be MIT/Apache?
2. Is German quality a hard requirement, or is English-first acceptable with
   `espeak` as the German fallback?
3. Does the project want to own audio server-side (replay/export/fan-out), or is
   per-tab browser synthesis acceptable?
4. Is a ~400 MB model download acceptable for the "recommended" install?

---

## 13. Sources

- Implementation: this repository (`services/core/src/ctra/tts`, `engines.py`,
  `runtime.py`), `docs/docs/voice.md`, `docs/docs/docker.md`,
  `services/core/Dockerfile`, `roadmap/02-transcription.md` (TRA-9),
  `roadmap/04-acting.md` (ACT-7), `HARDWARE_ANALYSIS.md`.
- Open-model landscape and licenses (Oct–Nov 2026): Cartesia "Best open-source TTS
  models, compared by license"; Micdrop "Best Open Source Text to Speech Models in
  2026"; Cekura license-checked roundup; Bland AI open-source comparison.
- Kokoro-82M model card (v1.0, 27 Jan 2025; 8 languages / 54 voices), Apache 2.0.
- Piper / `OHF-Voice/piper1-gpl` (GPL-3.0 engine, 40+ locales, per-voice licenses).
- Supertonic 3 (Supertone, 99 M, ONNX, 31 languages incl. German, MIT code /
  OpenRAIL-M weights, ~400 MB).
- Qwen3-TTS (Alibaba, Jan 2026; 0.6 B/1.7 B, Apache 2.0, 10 languages incl.
  German, native streaming).
- Chatterbox (Resemble AI, MIT; Multilingual V3; retired Aug 2026; Perth watermark).
- Coqui XTTS v2 (CPML, non-commercial), F5-TTS (CC-BY-NC weights), Zonos, Dia,
  Orpheus, Magpie TTS Multilingual, Moshi.
- Hosted latency/price benchmarks: Coval TTS benchmark (Sept–Nov 2026), Artificial
  Analysis TTS leaderboard (Nov 2026), Gradium and Deepgram API comparisons.
- Web Speech API: MDN compatibility tables; Chrome release notes; notes on network
  voices and `localService`; `web-speech-recommended-voices` (German voice list).
- Apple: Personal Voice support docs; WWDC23 "Extend Speech Synthesis with personal
  and custom voices"; `AVSpeechSynthesizer` on-device synthesis.
