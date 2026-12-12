---
sidebar_position: 1
title: "T-01 · Capture"
description: Microphone to segmented utterances over one WebSocket.
---

# T-01 · Capture

**Goal:** turn a browser microphone into a reliable, ordered stream of complete
utterances on the server, with bounded latency and honest backpressure.

**Stage:** ✅ Shipped in v0.1 · **Owner:** core + dashboard

## Done when

- [x] A Chromium page can capture mono 16 kHz int16 PCM and stream it over one
      WebSocket without per-chunk HTTP overhead.
- [x] The server closes utterances on silence, clips nothing at the start, and
      never builds an unbounded audio buffer.
- [x] Dropped audio is visible to the client instead of silently lost.
- [x] The Playwright suite can drive the path with a fake microphone.

## Tasks

### CAP-1 · AudioWorklet capture — ✅

- [x] Request microphone with echo cancellation, noise suppression and AGC.
- [x] Run capture in an `AudioWorklet`, not the React tree.
- [x] Resample to 16 kHz with linear interpolation when the context rate differs.
- [x] Emit int16 chunks at a configurable interval (100 ms default) plus a peak level.
- [x] Keep the worklet silent (gain 0) to avoid feedback.

### CAP-2 · Session socket — ✅

- [x] `GET /api/sessions` → `POST /api/sessions` → `/ws/{id}` handshake.
- [x] Binary frames are audio; text frames are JSON control.
- [x] Send `session.snapshot`, `session.state` and `presence` on connect.
- [x] Serialize sends per connection and drop dead sockets.
- [x] Reconnect with exponential backoff in the dashboard.

### CAP-3 · Energy segmenter — ✅

- [x] 20 ms frames, RMS threshold, configurable via `CTRA_VAD_THRESHOLD`.
- [x] 240 ms pre-roll so first phonemes survive.
- [x] 280 ms minimum speech and 650 ms silence hangover.
- [x] Forced cut at 15 s to bound latency.
- [x] Flush in-flight audio on disconnect.
- [x] Unit tests for chunk boundaries, blips, double utterances and forced cuts.

### CAP-4 · Backpressure — ✅ (minimum viable)

- [x] Bounded per-session ASR queue (32 segments).
- [x] Drop the oldest segment and emit a `warning` when full.
- [x] At most one ASR worker per session.

### CAP-5 · Device selection and hot swap — ⏳ Next

- [ ] Enumerate audio inputs with `enumerateDevices`.
- [ ] Switch device mid-session without dropping the socket.
- [ ] Recover from permission revocation and OS device changes.
- [ ] Show the active device label in the session header.
- [ ] e2e coverage using two fake devices.

### CAP-6 · Audio telemetry — ⏳ Next

- [ ] Count frames received, dropped and segmenter-forced cuts per session.
- [ ] Expose counters in `/api/health` and the dashboard footer.
- [ ] Alert when input is consistently below the VAD threshold.
- [ ] Add a noise-floor calibration button.

### CAP-7 · Resumable stream — 💭 Exploring

- [ ] Sequence audio frames and allow replay of the last N seconds after a
      reconnect.
- [ ] Evaluate WebTransport as an alternative transport.
- [x] Decide whether to persist raw audio: yes by default under
      `CTRA_DATA_DIR/recordings`, deleted with the session and switchable with
      `CTRA_RECORD_AUDIO=false`.

## Dependencies

- CAP-3 blocks T-02; segmentation quality dominates transcript quality.
- CAP-6 informs T-06 latency budgets.

## Risks

| Risk | Mitigation |
| --- | --- |
| Safari ignores requested sample rate | Worklet resamples; verify in browser matrix |
| Bluetooth mics add latency and dropouts | Document; prefer wired/USB for demos |
| Energy VAD fails in noisy rooms | Threshold calibration (CAP-6) and future model-based VAD |
