---
sidebar_position: 5
title: "T-05 · Dashboard"
description: Make the local loop legible, controllable and pleasant.
---

# T-05 · Dashboard

**Goal:** a React dashboard where a human can start a session, watch the
transcript and reasoning stream, inspect actions, and change settings without
touching a terminal.

**Stage:** ✅ Shipped (v0.1) · **Owner:** dashboard

## Done when

- [x] Sessions can be created, opened and deleted.
- [x] The microphone can be started and stopped with a visible state.
- [x] Transcript, reasoning, actions and artifacts update live.
- [x] Settings persist and apply to a running session.
- [x] Mock engines are labelled; errors are actionable.
- [x] The layout works on laptop and mobile widths.

## Tasks

### DSH-1 · Session board — ✅

- [x] List with counts, status dot, relative update time.
- [x] Create and navigate into a session.
- [x] Delete with confirmation.
- [x] Empty, loading and error states.

### DSH-2 · Live session — ✅

- [x] WebSocket hook with reducer, reconnect and connection indicator.
- [x] Level meter fed by the client worklet and server `audio.level`.
- [x] Auto-scrolling transcript with audio duration and ASR latency.
- [x] Streaming reasoning entries with engine/model badges.
- [x] Action receipts and artifact lists.
- [x] Markdown export link.

### DSH-3 · Settings — ✅

- [x] Model, language, debounce, context, auto-reason and system prompt.
- [x] Changes sent over the socket and persisted.
- [x] Voice on/off, per-session voice picker and spoken-reply toggle.
- [x] Stop control, per-reply replay button and a speaking indicator.
- [x] Runtime page with STT, LLM and TTS engine details plus env reference.

### DSH-4 · Rename and session metadata — ⏳ Next

- [ ] Inline title rename with optimistic update.
- [ ] Show model + language used per session in the list.
- [ ] Archive instead of delete for accidental clicks.
- [ ] API and UI tests for rename.

### DSH-5 · Search and navigation — ⏳ Next

- [ ] Full-text search over transcripts (SQLite FTS5).
- [ ] Jump to an utterance from a reasoning entry.
- [ ] Keyboard shortcuts: start/stop mic, reason, focus search.
- [ ] Sticky transcript day separators.

### DSH-6 · Approvals UI — ⏳ Next

- [ ] Queue panel for `confirm` action mode (see ACT-4).
- [ ] Approve/reject with payload diff.
- [ ] Pending count in the sidebar.

### DSH-7 · Accessibility and polish — ⏳ Next

- [ ] Axe audit with zero serious violations.
- [ ] Full keyboard path for mic, settings and export.
- [ ] Focus management for panels and dialogs.
- [ ] Reduced-motion and high-contrast checks.
- [ ] Light theme or a documented dark-only decision.

### DSH-8 · Multi-viewer presence — 💭 Exploring

- [ ] Show connected viewer initials instead of a count.
- [ ] Read-only mode indicator.
- [ ] Optional "follow the active session" board view.

### DSH-10 · German interface — ✅

- [x] EN/DE dictionaries for every dashboard string.
- [x] Sidebar language switch persisted in `localStorage`.
- [x] German date, time and relative-time formatting.
- [x] Document `lang` attribute updated for accessibility.
- [x] English-only Whisper model warning in session settings.
- [x] German default session titles.
- [ ] Additional locales on the same dictionary structure.

### DSH-9 · Waveform history — 💭 Exploring

- [x] Requires deciding whether raw audio is retained (privacy). Retained by
      default via `CTRA_RECORD_AUDIO`, with a session-level delete.
- [ ] If retained: waveform with utterance boundaries and click-to-seek.
- [ ] If not: keep the synthetic meter and document the choice.

### DSH-12 · Accuracy page — ✅

- [x] `GET /api/eval/asr` serves the last stored evaluation; `POST` streams a run.
- [x] Fixture clips are listed with profile, source, scene still and audio.
- [x] Model comparison table with WER, p95, RTF and per-clip scores.
- [x] Reference and transcripts expand per clip.
- [x] Empty state points at `make eval-asr`; EN and DE copy.
- [ ] Filter by profile or language when the set grows.

### DSH-11 · Recording replay and benchmarks — ✅

- [x] Recording tab with a seekable WAV player, duration, size and download.
- [x] Live `audio.progress` updates while the recording grows.
- [x] Model picker, optional language and reference transcript.
- [x] Streamed benchmark progress, latency percentiles, realtime factor and WER.
- [x] Persisted run history with transcripts per model.

## Design constraints

- No component talks to the network directly; use `api.ts` or `useSession`.
- Live updates must be idempotent: the snapshot and incremental events can
  arrive in any order after a reconnect.
- The UI must remain useful with mock engines; never imply real inference is
  running when it is not.

## Risks

| Risk | Mitigation |
| --- | --- |
| Event reducer drift from the server contract | Shared types and integration tests |
| Long transcripts hurt render performance | Virtualise the list (DSH-5 prerequisite) |
| Mobile microphone quirks | Manual QA matrix in the testing doc |
