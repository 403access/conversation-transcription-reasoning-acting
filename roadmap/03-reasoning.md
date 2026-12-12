---
sidebar_position: 3
title: "T-03 · Reason"
description: Streamed local reasoning over a bounded slice of live context.
---

# T-03 · Reason

**Goal:** ask a local model what matters *now*, stream the answer as it is
generated, and keep the prompt bounded, cancellable and grounded in the
transcript.

**Stage:** ✅ Shipped (baseline) · **Owner:** core

## Done when

- [x] Ollama streams tokens to the dashboard over the session socket.
- [x] Automatic passes are debounced and cancelled when new speech arrives.
- [x] Context is limited to the last N utterances.
- [x] The model can propose actions using a fenced JSON block.
- [x] Failures fall back to mock reasoning without killing the session.

## Tasks

### REA-1 · Ollama adapter — ✅

- [x] `POST /api/chat` with `stream: true`, NDJSON parsing.
- [x] Read timeout disabled; connect timeout short.
- [x] Surface server errors as `reasoning.failed`.
- [x] Probe `/api/tags` for availability and installed models.

### REA-2 · Scheduling — ✅

- [x] Per-session debounce timer, cancelled on newer utterances.
- [x] Manual `control.reason` bypasses the debounce.
- [x] A per-session lock prevents overlapping passes.
- [x] Latency measured end-to-end and stored.

### REA-3 · Action contract — ✅

- [x] System prompt defines the only two allowed actions.
- [x] Parser strips fenced blocks and tolerates `json` fences.
- [x] Malformed blocks are preserved instead of silently dropped.
- [x] At most four actions per pass.

### REA-4 · Context strategy — ⏳ Next

- [ ] Rolling summary of older utterances plus verbatim recent lines.
- [ ] Token-budget estimate per model with a hard cap.
- [ ] Include session title, operator prompt and artifact state.
- [ ] Deduplicate repeated lines before prompting.
- [ ] Golden tests for prompt assembly.

### REA-5 · Latency budget and cancellation — ⏳ Next

- [ ] Abort a pass after a configurable deadline (e.g. 8 s).
- [ ] Emit partial reasoning with a `truncated` flag.
- [ ] Show time-to-first-token and total latency in the UI.
- [ ] Benchmark 3B/7B models on Apple Silicon and publish numbers.

### REA-6 · Grounding and injection defence — ⏳ Next

- [ ] Wrap the transcript in explicit data delimiters in the prompt.
- [ ] Add an eval where the transcript contains instructions; the model must not
      follow them.
- [ ] Never let transcript text alter the action allowlist.
- [ ] Log rejected action attempts with the originating text.

### REA-7 · Reasoning evals — ⏳ Next

- [ ] Ten scripted conversations with expected "what matters" bullets.
- [ ] Score factual grounding and action precision/recall.
- [ ] Run against mock, 3B and 7B models.
- [ ] Publish results in the docs and use them for prompt changes.

### REA-8 · Structured action pass — 💭 Exploring

- [ ] Compare one streamed prose pass plus parsing against a second
      `format: json` pass.
- [ ] Measure added latency versus action reliability.
- [ ] Decide only with REA-7 data.

## Dependencies

- Requires TRA final utterances and ACT for execution.
- REA-4 and REA-5 depend on real model availability for measurement.

## Risks

| Risk | Mitigation |
| --- | --- |
| Small models over-summarise or invent details | Grounding eval and strict prompt |
| Long sessions blow the context window | Rolling summary (REA-4) |
| Slow models make the loop feel dead | TTFT metric, deadline, smaller defaults |
| Prompt injection through speech | Transcript-as-data framing and eval |
