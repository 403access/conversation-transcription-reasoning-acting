# CTRA — What Changed, What Is Slow Now, and Whether to Go Native

**Date:** 13 December 2026  
**Scope:** review of the changes since the previous architecture assessment, verification of the new performance claims, and a staged plan for the next performance step — including native options  
**Machine:** Apple M3 MacBook Air, 8 CPU cores, 10-core GPU, 24 GB unified memory, macOS 27.2.1

> **PR #9 status (merged on `origin/main` as `54d39ef`):** most of the P0/P1
> plan is now implemented — MPS ASR, shorter segmentation, Ollama governance,
> chunked TTS, dashboard memoisation/batching, shared ASR pool, recording guard,
> queued fan-out, incremental peaks, a multi-session estimator and diagnostics,
> and a Parakeet profile. The remaining gaps and the integration work are in
> §1.2 and §4. Local `main` was merged with `origin/main` in `b793ccc`; the
> clickable-word and accuracy commits now coexist with PR #9.

---

## 1. What changed since the last assessment

### 1.1 PR #9 — performance implementation

The last report was committed at `fb3a7a2`. PR #9 (`feat/performance-improvements`,
merged as `54d39ef` on `origin/main`) implements most of the first performance
plan in one commit per phase. It is based on `ac75463`.

| Area | Implemented in PR #9 | Status |
| --- | --- | --- |
| ASR backend | `CTRA_ASR_DEVICE=auto` resolves to CTranslate2 MPS on arm64 macOS, `float16`; CPU int8 fallback on load failure; `CTRA_ASR_COMPUTE_TYPE` | ✅ |
| Segmentation | Live defaults 650 → 450 ms silence, 15 → 8 s forced cut; eval harness keeps 650/15 for comparability | ✅ |
| Ollama | `keep_alive` default 30 m, `num_predict` capped at 160, `/api/ps` exposed through `/api/system` | ✅ |
| TTS | Sentence chunking (`CTRA_TTS_CHUNK_CHARS=240`), `speech.chunk` events, client playback queue, `speech.final` aggregates | ✅ |
| Dashboard | Memoised panels, memoised timeline, 50 ms reasoning-delta batching, `content-visibility` for offscreen rows, level meter isolated | ✅ (but see clickable-word conflict) |
| ASR lifecycle | Ref-counted model pool keyed by engine/model/device/compute, serialized decodes, idle TTL, runtime eviction, `CTRA_MAX_SESSIONS=8` (close code 4429) | ✅ |
| Recording | Per-session `CTRA_RECORDING_MAX_GB=2`, 80 % warning, clean stop; optional total/age retention that never deletes an active session | ✅ |
| I/O | Fan-out serialized once and queued per connection; waveform peaks one per 100 ms and reads only appended bytes | ✅ |
| Estimator/diagnostics | `/api/resources/estimate` accepts `sessions`/`recording_hours`; measured first-load/marginal ASR memory; browser/OS reserve; `/api/diagnostics` | ✅ |
| Model choice | `parakeet` profile and `CTRA_ASR_PREFER`; default auto still prefers faster-whisper | ✅ |
| Opus/FLAC archive | Not included | ❌ |
| Streaming/partial ASR | Not included (deferred to a research spike) | ❌ |
| MLX-LM evaluation | Not included | ❌ |

The PR's own verification: 162 pytest, 27 Playwright, clean ruff, `tsc`, and
Docusaurus build. The MPS claim is 2.06× on one clip; the PR notes it is not yet
validated on the full WER fixture set.

### 1.2 Branch divergence and integration risk

`origin/main` and local `main` diverged at `ac75463`:

- **`origin/main` (`54d39ef`)** contains PR #9 but **not** the clickable-word
  playback (`73c0c99`) or the ten-clip accuracy report (`38cebb9`).
- **Local `main` (`38cebb9`)** contains waveform, clickable words and the
  accuracy report, but **not** PR #9's performance work.

This is exactly the conflict the PR description predicted. A `git merge-tree
main origin/main` check (no working-tree changes) reports **four content
conflicts**, with the rest auto-merging:

| File | Conflict / auto-merge | Integration needed |
| --- | --- | --- |
| `apps/dashboard/src/components/TranscriptPanel.tsx` | **Conflict**: PR memoisation vs word buttons | Keep memoisation/content-visibility and render words cheaply (memo per utterance or event delegation) |
| `services/core/src/ctra/recordings.py` | **Conflict**: waveform helpers vs incremental peaks/recording guard | Keep PR #9's incremental tail read and budget metadata; preserve clip/range helpers |
| `services/core/src/ctra/runtime.py` | **Conflict**: imports (words vs pool) | Trivial import merge; verify pool lease + `word_timings()` and TTS chunk paths coexist |
| `services/core/tests/test_recordings.py` | **Conflict**: both branches added recording tests | Keep both test sets |
| `services/core/src/ctra/asr/faster_whisper.py` | Auto-merges | Result combines MPS device/compute with `word_timestamps=True`; make timestamps conditional and add decode-time CPU fallback |
| `services/core/src/ctra/store.py` | Auto-merges | Keeps the `words` column/migration; verify inserts from the pooled runtime |
| `services/core/src/ctra/api.py` | Auto-merges | Keeps `/audio/clip` + `/diagnostics` + incremental peaks; verify routes |
| `apps/dashboard/src/pages/SessionPage.tsx` | Auto-merges | Keep PR #9's memoised timeline/panels plus word playback |
| `apps/dashboard/src/lib/useSession.ts` | Auto-merges | Keep `speech.chunk` queue and batched deltas; word playback is separate |

**Recommendation (done):** rebase `73c0c99` and `38cebb9` onto `origin/main`
(or merge `origin/main` into local `main` on an integration branch) before any
further performance work. The runtime conflict was mostly imports; the real
design work was `TranscriptPanel` (memoisation vs per-word buttons) and making
the merged `faster_whisper.py` conditional.

**Status:** merged in `b793ccc`; 174 pytest, 28 Playwright, `tsc` and ruff are
clean. The merged transcript now memoises each line and caches its word timings.

### 1.3 New feature costs that remain

Even after PR #9, some costs remain visible:

| Change | Cost | Where it shows |
| --- | --- | --- |
| `word_timestamps=True` on every Whisper utterance (local branch) | +7–21 % ASR CPU; ~5 % on MPS | Live transcript p95, battery |
| Word buttons in the transcript (local branch) | One `<button>` per word, each with i18n labels and handlers | 1 h at 150 wpm ≈ 9,000 extra DOM nodes; re-rendered on level events unless memoised/delegated |
| Recording files | Raw PCM, 110 MiB/h/session | Disk; quota stops at 2 GB but does not compress |
| TTS chunks | Many base64 WAV events instead of one | Better first audio, but still base64/WAV, not Opus/streaming |
| ASR pool | Serialized decodes per model (`CTRA_ASR_CONCURRENCY=1`) | Queueing across concurrent sessions; no `asr_wait_ms` metric yet |


---

## 2. Verification of the new performance numbers

### 2.1 MPS: implemented on `origin/main`, not yet integrated locally

PR #9 adds `CTRA_ASR_DEVICE=auto` → MPS on arm64 macOS, `float16`, with a CPU
int8 fallback. That is the right implementation. The pre-merge checkout used
`device="auto"` / `int8`, so the CPU/MPS numbers below were measured by forcing
the backend explicitly with `assess_asr_backend.py`; the merged tree now has both
paths and the conditional timestamps described here.

A repeat on the 15 s fixture:

```text
model=base fixture=clean-interrogation.wav clip=15.0s runs=3
 device  compute words  load s  median s  best s    RTF    sim chars
    cpu     int8 False    0.54      0.67    0.67   22.5  1.000 331
    cpu     int8  True    0.00      0.73    0.73   20.6  1.000 331
    mps  float16 False    0.27      0.50    0.49   30.3  0.994 329
    mps  float16  True    0.00      0.52    0.52   28.9  0.994 329
```

Reading it:

- **MPS vs CPU:** 1.35–1.40× on this run, 1.55–1.60× on 5 s and 8 s clips.
  The PR's 2.06× is a best case under CPU contention; MPS is much less sensitive
  to CPU load. Plan for **1.4–1.6× typical, up to 2× on a busy CPU**.
- **On the full ten-fixture eval, MPS is roughly parity, not 2×.** With the
  merged conditional-timestamp code:
  `base` MPS 26.1–26.2 % WER, p95 1.07–1.12 s, RTF 17.6–18.8; CPU 26.1 % WER,
  p95 0.98–1.10 s, RTF 18.2–18.8. `small` was CPU 1.46 s p95 vs MPS 1.88 s
  in one pair (same 21.5 % WER). The 2.06× result was one clean 15 s clip under
  CPU contention; most live segments are shorter and MPS launch/transfer
  overhead eats the win.
- **Word timestamps are expensive on CPU:** +7–21 % (0.67 → 0.73 s here,
  +21 % on the 8 s clip). On MPS they cost **~5 %** (0.49 → 0.52 s).
- The text is 99.4 % similar; WER parity across the full fixture set is still
  the gate before MPS becomes the unconditional default.

**Decision:** keep MPS as an opt-in `CTRA_ASR_DEVICE=mps` / `auto` choice, but
do not use “2× faster” as the planning number. The honest headline is
**roughly parity on the ten fixtures, 1.4–1.6× on long clean clips, and a
different CPU/GPU contention profile**. If p95 matters more than GPU offload,
`CTRA_ASR_DEVICE=cpu` is a legitimate default on this machine.

Two integration notes:

1. PR #9's adapter does **not** include `word_timestamps`; local main does. The
   merged adapter should keep MPS + `WordTiming` and default precise timestamps
   only when the effective device is MPS.
2. The fallback currently covers **model load**, not a decode-time MPS failure.
   A session that loads on MPS but fails during `transcribe()` will degrade to
   mock ASR. Add a one-shot retry on CPU for decode failures before degrading.


### 2.2 Accuracy numbers

The canonical ten-clip report (`reports/asr-accuracy/2026-12-13`, local branch)
says:

| Model | WER | p95 | RTF |
| --- | ---: | ---: | ---: |
| `base` | 26.6 % | 2.0 s | 7.2× |
| `small` | 20.1 % | 8.0 s | 2.2× |
| `large-v3-turbo` | 15.7 % | 16.5 s | 0.7× |
| Parakeet TDT v3 | **17.6 %** | **0.9 s** | **15.6×** |

`PERFORMANCE_ANALYSIS.md` and `docs/docs/performance.md` had been quoting
27.2 % / 7.3× for `base` and 18.2 % / 15.2× for Parakeet from an earlier run;
this pass corrected them to the canonical report. The report predates
`word_timestamps=True`, so a fresh eval on the merged code will show somewhat
higher CPU p95 for Whisper; MPS makes that cost mostly disappear.

### 2.3 Remaining feature costs after PR #9

| Change | Cost | Where it shows | Status |
| --- | --- | --- | --- |
| `word_timestamps=True` on every Whisper utterance (local branch) | +7–21 % ASR CPU; ~5 % on MPS | Live transcript p95, battery | **Remaining** — make conditional |
| Word buttons in the transcript (local branch) | One `<button>` per word, each with i18n labels and handlers | 1 h at 150 wpm ≈ 9,000 extra DOM nodes; re-rendered on level events | **Remaining** — memoise/delegate/virtualise |
| Waveform peaks | O(file) scan on every size change | Was 50 MB ≈ 7 ms; 8 h ≈ 120 ms | **Fixed in PR #9** — incremental tail read |
| Recording | Raw PCM, 110 MiB/h/session | Disk; 2 GB cap stops at ~18 h | **Remaining** — Opus/FLAC deferred |
| TTS chunks | Many base64 WAV events instead of one | Better first audio, but still base64/WAV | **Improved**; streaming/Opus remains |
| ASR pool | Serialized decodes per model (`CTRA_ASR_CONCURRENCY=1`) | Queueing across concurrent sessions; no `asr_wait_ms` yet | **New trade-off** — measure |
| MPS default | Shares the GPU with Ollama; experimental | Combined ASR + LLM throughput | **Needs paired benchmark** |

The first two are the reason a long session can still feel slower than the core
measurements suggest. PR #9 fixes the waveform scan and the whole-page render
loop, but the clickable-word branch is not in that merge.


---

## 3. Where the time actually goes

After PR #9 the default loop is:

```text
speech ends
  → 450 ms VAD hangover (was 650)
  → whole-utterance ASR, MPS by default (0.4–0.7 s for 5–8 s; CPU fallback)
  → 1.2 s reasoning debounce
  → LLM reply, capped at 160 tokens (1.2–2.8 s)
  → sentence-chunked TTS: first chunk after ~0.3–1.0 s
  → base64 WAV chunk over WebSocket; client queue plays it while the LLM/TTS continue
```

Typical **speech end → transcript visible** is now roughly **0.9–1.5 s**;
**speech end → first spoken word** is roughly **3.8–5.5 s**. The structural limits
that remain are:

1. **Endpointing still waits for silence** (450 ms, plus ASR pass). No model
   speedup removes the hangover.
2. **ASR still processes a finished segment.** It cannot emit words while the
   person is still speaking.
3. **Reasoning still starts after the transcript is final and a debounce.**
4. **TTS chunks the reply, but each chunk is still synthesized as a complete
   WAV before it is sent.**

Python, SQLite and FastAPI are not the problem. A native rewrite of the
orchestrator alone would leave all four limits in place.

---

## 4. What remains after PR #9

### 4.1 Already shipped — verify, don't re-plan

PR #9 implements the previous P0/P1 list. The roadmap should now spend its time
on verification and integration, not on re-implementing these:

- MPS ASR with CPU fallback.
- 450 ms silence / 8 s live segmentation.
- Ollama `keep_alive`, 160-token cap and `/api/ps` visibility.
- Sentence-chunked TTS with client playback queue.
- Dashboard memoisation, delta batching and level-meter isolation.
- Shared, ref-counted ASR pool with idle eviction and a session cap.
- Recording budget/retention guard.
- Queued fan-out and incremental waveform peaks.
- Session-aware estimator and `/api/diagnostics`.
- Parakeet profile and `CTRA_ASR_PREFER`.

Required verification after integration:

1. **Merge the clickable-word branch into PR #9** (see §1.2). Without this, the
   dashboard loses word playback; with a naive merge, it can lose PR #9's
   memoisation.
2. **Re-run `make eval-asr`** on the merged adapter. MPS is auto now, and the
   local branch adds word timestamps; the existing accuracy report used CPU
   without word timestamps.
3. **Benchmark MPS ASR + Ollama together.** MPS shares the Metal GPU with
   Ollama. A 1.4–1.6× ASR win in isolation can shrink or reverse under a live
   LLM stream.
4. **Measure pool queueing.** `CTRA_ASR_CONCURRENCY=1` serializes decodes per
   model. Add `asr_wait_ms` to the utterance event and test 3–4 concurrent
   sessions before raising concurrency.
5. **Check TTS chunk semantics.** Confirm `speech.final` still carries the last
   chunk plus aggregates, export/replay still receive the full text, and Stop
   cancels the client queue, not just the server task.

### 4.2 P0 — integration and cheap remaining wins (days)

**Status after this pass:**

| Item | Status |
| --- | --- |
| Merge PR #9 + clickable words/accuracy | **Done** (`b793ccc`); 174 pytest, 28 Playwright, tsc/ruff clean |
| Conditional word timestamps + decode-time CPU fallback | **Done** (`17b66c1`); precise on MPS, estimated on CPU |
| Memoise clickable transcript lines | **Done** (`17b66c1`); per-line memo + `Transcript.words` arrays cached |
| `asr_wait_ms`, pool wait depth, `tts_first_chunk_ms` | **Done** (`17b66c1`, `7762ab2`) |
| MPS full-fixture validation | **Done**: `base`/`small` WER same, p95 parity; MPS is not a reliable 2× |
| Event-delegation/virtualisation beyond memoised lines | **Remaining** (optional if long sessions still feel slow) |

The detailed items below are retained as the rationale.

1. **Combine MPS + word timestamps in one adapter.** — done.
   - The merge auto-combines them in `faster_whisper.py`; verify the result and
     default precise timings on only when the effective device is MPS; off/
     estimated on CPU.
   - Add a decode-time MPS→CPU retry (the PR only falls back on load).
   - Expected: keep the MPS win and recover 7–20 % CPU ASR on the fallback path.

2. **Make the clickable-word UI cheap.** — memoised; further virtualisation optional.
   - Memoise `TranscriptPanel` after adding words, or render one text span with
     event delegation and a single active-word overlay.
   - Do not recreate `transcriptWords()` arrays for every utterance on every
     level event; memoise per utterance id.
   - Keep PR #9's `content-visibility` and add windowing after ~500 lines.
   - Expected: the PR's render isolation survives the clickable-word feature.

3. **Instrument the pool and the new chunks.** — done.
   - `asr_wait_ms` per utterance, pool refcounts, per-model queue depth.
   - `tts_first_chunk_ms` and `tts_chunk_count` in diagnostics.
   - Expected: makes the next decisions measurable rather than speculative.

4. **Verify MPS WER and model-size behaviour.** — done for `base`/`small`; extend to medium/large.
   - Run the ten fixtures on CPU vs MPS; check small/medium/large models, not just
     `base`.
   - Decide whether `auto` should use MPS for every model or only tiny/base/small.
   - Result: `base` 26.1–26.2 % WER both, p95 1.07–1.12 s MPS vs 0.98–1.10 s CPU;
     `small` 21.5 % both, p95 1.88 s MPS vs 1.46 s CPU. Keep MPS as an opt-in
     contention trade-off; do not plan on 2×.

### 4.3 P1 — the remaining latency step (1–2 weeks)

5. **Streaming ASR with end-of-utterance detection.**
   - Replace the energy-VAD-then-whole-utterance path with a streaming engine
     that emits partial words and finalizes on EOU.
   - Options: native FluidAudio Parakeet EOU (320 ms chunks, ANE), WhisperKit
     eager streaming, Apple `SpeechAnalyzer` volatile results, or sherpa-onnx
     streaming as a cross-platform fallback.
   - Add `transcript.partial` events and a UI that renders hypothesis text
     differently from confirmed text.
   - Expected: first words **0.2–0.6 s** after speech, final transcript
     **0.5–0.9 s** after the endpoint; removes the fixed 8 s cut.

6. **Overlap the pipeline instead of running it end to end.** — **speech side done**
   (`f14d019`), partial-ASR side remains.
   - Complete sentences are now enqueued to a speech worker while the LLM is
     still streaming; the first sentence is synthesized and sent without waiting
     for the full reply.
   - Remaining: start reasoning on a stable partial or on the first sentence of
     the final transcript; debounce on semantic boundaries rather than a fixed
     1.2 s.
   - Expected: first spoken word **~2.5–4 s** instead of 4–7 s.

7. **Recording compression.**
   - The guard exists; Opus/FLAC is still deferred because the WAV range, clip,
     peaks and benchmark readers need a second container.
   - Expected: 110 MiB/h → ~11 MiB/h with Opus; 2 GB cap becomes ~180 h.

8. **MLX-LM evaluation.**
   - Only after ASR/streaming; compare an MLX-format 3B/7B against Ollama on the
     same prompts and context. Do not assume a win; the M3 base is bandwidth
     limited for larger models.

### P2 — only with a product reason

- Streaming LLM-to-TTS with barge-in.
- Native desktop shell.
- Diarization, partial transcripts across languages, cloud opt-in.


---

## 5. Does “go native” make sense?

**Yes, but not as a full rewrite first.** Go native where Apple's stack changes
the physics: **speech recognition on the Neural Engine, streaming audio, and
eventually the UI.** Do not rewrite FastAPI/SQLite/orchestration in Rust or
Swift just for speed; the measurements show that layer costs milliseconds.

### 5.1 The options

| Option | What it replaces | Expected gain | Cost / risk | Verdict |
| --- | --- | --- | --- | --- |
| **MPS ASR** (not native) | CTranslate2 CPU | 1.4–1.6× ASR typical; 2× best case; word timestamps ~free | Experimental backend; shares GPU with Ollama | **Shipped in PR #9 — verify WER/contention** |
| **Native ASR sidecar** (Swift + FluidAudio/WhisperKit) | Python ASR process/model per session | 2–4× ASR, streaming partials, 100–500 MB shared, ANE not GPU | 2–4 weeks; macOS-only helper, packaging/signing, WER validation | **Best next step** |
| **Apple SpeechAnalyzer** (macOS 27+) | ASR model management entirely | Streaming, volatile results, zero app model memory, German supported; ten-fixture 16.3% WER/p95 367 ms | 1–2 week integration; 10 languages; Apple-controlled model | **Wired opt-in** (`native/ctra-asr`) |
| **Full native SwiftUI app** | Browser + Python + WebSocket | Removes browser/Python overhead; direct audio; best battery/UX | 2–3 months; loses Linux/Docker/web viewers; packaging/CI | **Only if macOS-first** |
| **MLX/llama.cpp LLM** | Ollama GGUF | Potentially 1.3–2× decode; better ANE/GPU integration | Model conversion, quality checks; Ollama already Metal | **Test after ASR** |
| **AVSpeechSynthesizer / native TTS** | `say` subprocess + base64 WAV | Streaming first audio, native playback | macOS-only; loses server-side fan-out unless kept as an option | Pair with native app |
| **Rust/C++ orchestrator** | FastAPI/asyncio/SQLite | ~0 measurable | High rewrite cost | **Don't** |

### 5.2 Native ASR choices

| Native stack | Model | Strengths | Watch-outs |
| --- | --- | --- | --- |
| **FluidAudio** | Parakeet TDT v3 / Ultra / EOU 120M | ANE, 25 European languages, streaming EOU at 160/320 ms, word/token timestamps, very high RTF | Young SDK; macOS/iOS focus; model licenses (Parakeet CC-BY); validate German WER |
| **WhisperKit** | Whisper tiny→large-v3-turbo | ANE, 100 languages, streaming/eager word confirmation, word timestamps, VAD, diarization ecosystem | Whisper's 30 s window and model accuracy; Core ML model downloads/compile |
| **Apple SpeechAnalyzer** | Apple's on-device model | Streaming volatile/final results, word timestamps, zero app model memory, German (`de-DE/AT/CH`), OS-managed updates; **16.3% WER/p95 367 ms ten-fixture** | Only ~10 languages; no auto language detection; no custom vocabulary/weights; accuracy not published |
| **sherpa-onnx streaming** | Parakeet/Zipformer | Cross-platform, stays in Python, no Swift | CPU only in the current build; CoreML EP was slower than CPU in a quick test |

For a **macOS-first** product, the strongest practical combination is:

```text
AVAudioEngine → FluidAudio Parakeet (ANE, streaming EOU, word timestamps)
              → MLX or llama.cpp (GPU) for reasoning
              → AVSpeechSynthesizer (streaming) or Piper
              → SwiftUI transcript with virtualised rendering
```

For a **cross-platform/local-first** product, keep the Python core and add a
native macOS ASR helper behind the `Transcriber` protocol:

```text
React (optimised) ⇄ WebSocket ⇄ FastAPI orchestrator
                                   │ Unix socket / JSON lines
                                   ▼
                         Swift ASR helper (FluidAudio/WhisperKit, ANE)
                                   │ partial + final transcript
                                   ▼
                         Ollama/MLX + say/Piper + SQLite/PCM
```

This preserves Linux/Docker, tests and the dashboard, while the macOS path gets
ANE acceleration and streaming partials. The helper can be optional: if it is
missing or fails, fall back to faster-whisper MPS/CPU.

### 5.3 Why not rewrite everything native now?

- **The seconds are in the models and the pipeline, not the web stack.**
  SQLite commits are ~0.07 ms, the segmenter ~6 ms/30 s, base64+JSON ~7 ms per
  reply. A native rewrite would not move the 450 ms hangover, the 1.2 s
  debounce, or the per-sentence TTS wait.
- **Cross-platform and CI are real assets.** Linux/Docker, pytest, Playwright
  and the static docs all assume Python/Node. A SwiftUI-only app would need a
  second CI, test and release pipeline.
- **Native is not automatically faster for the LLM.** Ollama already uses Metal;
  MLX can win on decode, but the gap depends on model format and runtime. Test
  before committing.
- **The web UI can be fixed cheaply.** Memoisation, virtualisation, event
  delegation and rAF batching address the measured render regressions without a
  rewrite.

**Decision:** PR #9 is integrated; the P0 fixes are in. The native Apple
SpeechAnalyzer sidecar is now wired as an opt-in engine and beats the ten-fixture
baseline (16.3% WER, p95 367 ms, 67.8 MB core RSS). The remaining native work is
emitting its volatile partials through `transcript.partial`; build the full
native app only if CTRA becomes a macOS-first product.

---

## 6. Target latency and capacity

| Metric | Before PR #9 | After PR #9 (current `origin/main`) | Native ASR + streaming |
| --- | ---: | ---: | ---: |
| First partial words | — | — | **0.2–0.6 s** |
| Speech end → final transcript | 1.3–2.4 s | **0.9–1.5 s** | **0.4–0.9 s** |
| Reasoning start | +1.2 s debounce | +1.2 s debounce | +0.2–0.5 s |
| First spoken word | 5–10 s | **3.8–5.5 s** | **2.5–4 s** |
| 4 Whisper sessions RSS | 924 MB | **288 MB measured** (pool) | ~0.5–1 GB shared |
| 3 Parakeet sessions RSS | ~2.7 GB | **~1.25 GB measured for 2** (pool) | ~0.5–1 GB shared |
| Dashboard renders/s | 15–50 full page | **2–5 isolated** | 2–5 isolated |
| Word click → audio | 50–150 ms | 30–80 ms | **< 20 ms** (native buffer) |
| Recording disk | 110 MiB/h | 110 MiB/h (2 GB quota) | ~11 MiB/h (Opus) |

These are targets, not commitments; the first step is instrumentation.

---

## 7. Migration plan

### Phase 0 — integration and baseline (1–2 days) — **done**

- Rebase `73c0c99` + `38cebb9` onto `origin/main` (`54d39ef`) or merge
  `origin/main` into an integration branch. Resolve the pool + word-timestamp
  conflict first. **Merged in `b793ccc`.**
- Run `pytest`, Playwright, `tsc` and the Docusaurus build on the merged tree.
  **174 pytest, 28 Playwright, tsc/ruff clean.**
- Re-run `make eval-asr` (MPS is auto now; word timestamps are on) and record
  CPU vs MPS WER/p95. **Done: WER parity, p95 parity; MPS is not a reliable 2×.**
- Run a paired live benchmark: MPS ASR + Ollama streaming + chunked TTS.
  **Still open — Ollama was unloaded during the eval.**
- Add `asr_wait_ms`, `tts_first_chunk_ms`, pool queue depth and model load time
  to the existing diagnostics. **Done in `17b66c1` and `7762ab2`.**
- Add a 1 h mock-utterance browser profile: JS heap, DOM nodes, long tasks,
  scroll FPS. **Still open.**

Acceptance: merged tree passes all suites; MPS WER parity or an explicit
fallback decision; pool queueing quantified; no word-playback regression.

### Phase 1 — remaining cheap wins (2–4 days) — **mostly done**

- Conditional word timestamps: precise on MPS, estimated on CPU. **Done.**
- MPS decode-time fallback (not only load-time). **Done.**
- Make the clickable-word transcript cheap: memoise per utterance, event
  delegation or virtualisation; keep PR #9's `content-visibility`. **Line
  memoisation done; event delegation/virtualisation remains optional.**
- Validate MPS on `base`/`small`/`medium`, not only one clip. **Base/small done;
  medium/large remain.**
- Verify TTS chunk/final, Stop, export and replay semantics. **E2E voice tests
  pass; a manual export/replay check remains.**

Acceptance: CPU fallback recovers 7–20 % ASR; long-session long tasks < 50 ms;
TTS first chunk < 1 s; no regression in e2e.

### Phase 2 — streaming and pipeline overlap (1–2 weeks)

- Streaming ASR (native helper or sherpa streaming) with EOU.
- `transcript.partial` protocol and UI.
- Start reasoning on stable partials; stream LLM; synthesize the first sentence
  while the LLM continues.
- Recording compression (Opus/FLAC) after the container readers are ready.

Acceptance: final transcript p95 < 1 s after endpoint; first spoken word p95
< 4 s; 4 sessions < 1 GB ASR; idle returns to baseline; zero dropped utterances
under normal load.

### Phase 3 — native ASR sidecar (2–4 weeks) — **mostly done**

- Swift helper using Apple SpeechAnalyzer; `native/ctra-asr`, wired via
  `CTRA_ASR_ENGINE=apple-speech`.
- Persistent stdio protocol; one helper process per pooled transcriber.
- Ten-fixture result: **16.3% WER, p95 367 ms, RTF 36.2×, 67.8 MB core RSS**.
- The helper's volatile results now stream as `transcript.partial`; the
  dashboard shows a live partial line and clears it on `utterance.final`.
- Evaluate FluidAudio Parakeet only if Apple's 10-language limit is a problem.

Acceptance: native path meets or beats Parakeet WER, 2× ASR speed, < 500 MB
shared, first partial < 600 ms; fallback is seamless. **Met on WER/speed/RSS and
partial delivery.**

### Phase 4 — native app (only if macOS-first)

- SwiftUI + AVAudioEngine + FluidAudio/SpeechAnalyzer + MLX/llama.cpp +
  AVSpeechSynthesizer.
- Keep the Python core as a headless/CLI/CI implementation and protocol
  reference.
- Reuse the same evaluation fixtures and acceptance metrics.

---

## 8. What not to do

- Do not rewrite FastAPI, SQLite or the orchestrator in Rust/Swift for speed.
- Do not make a full native app the first move; it delays the measurable wins.
- Do not merge PR #9 over the clickable-word branch without resolving the
  pool + `Transcript.words` + memoised-panel conflict.
- Do not ship MPS as an unconditional default without a WER gate and a
  decode-time CPU fallback.
- Do not run MPS ASR and Ollama simultaneously without measuring GPU contention;
  ANE-native ASR is the better long-term split.
- Do not keep `word_timestamps=True` on CPU for every utterance by default.
- Do not ship one `<button>` per word for hour-long transcripts without
  memoisation, event delegation or virtualisation.
- Do not reintroduce an O(file) waveform scan; PR #9's incremental tail read is
  the right shape.
- Do not add PyTorch or a multi-gigabyte model to the base install.

---

## 9. Reproduction

```bash
# Inspect the merged performance branch
git fetch origin
git log --oneline ac75463..origin/main
git diff --stat ac75463..origin/main

# CPU vs MPS, with/without precise word timestamps
make assess-asr
uv run --project services/core python services/core/scripts/assess_asr_backend.py \
  --model base --start 6 --duration 15 --runs 5

# Existing capacity and model-lifecycle measurements
make assess-runtime
make assess-ollama
make assess-capacity

# Accuracy and latency over the ten fixtures
make eval-asr

# Verification gates from PR #9
uv run --project services/core pytest -q
npm run typecheck
npm run test --workspace @ctra/e2e
npm run build --workspace @ctra/dashboard
```

Native prototypes should be evaluated against the same fixtures and the same
metrics: WER, p50/p95 utterance latency, first partial, final after endpoint,
peak RSS, and energy. Do not compare a native demo on one clean clip with the
CPU numbers from a loaded machine.

## 10. Sources

- [PR #9](https://github.com/403access/conversation-transcription-reasoning-acting/pull/9)
  — the merged performance implementation (`54d39ef`).
- [`docs/docs/performance.md`](docs/docs/performance.md) — current latency
  budget and improvement plan.
- [`reports/asr-accuracy/2026-12-13/README.md`](reports/asr-accuracy/2026-12-13/README.md)
  — canonical ten-clip accuracy run (local branch; not in `origin/main` yet).
- [`RESOURCE_USAGE_AND_CAPACITY.md`](RESOURCE_USAGE_AND_CAPACITY.md) — measured
  memory/disk and the per-session model problem.
- [WhisperKit](https://github.com/argmaxinc/WhisperKit) — Core ML/ANE Whisper,
  streaming and word timestamps.
- [FluidAudio](https://github.com/FluidInference/FluidAudio) — Core ML/ANE
  Parakeet, streaming EOU and diarization.
- [Apple SpeechAnalyzer](https://developer.apple.com/documentation/speech/speechanalyzer)
  — macOS 26+ on-device streaming transcription with volatile results.
- [MLX](https://github.com/ml-explore/mlx) and
  [mlx-lm](https://github.com/ml-explore/mlx-lm) — Apple-silicon LLM runtime.
