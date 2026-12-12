---
sidebar_position: 8
title: "T-08 · Profiles"
description: Named AI stacks and pipeline cadences for every scenario.
---

# T-08 · Profiles

**Goal:** let an operator choose a complete local setup — models, language and
reasoning cadence — without editing environment variables or restarting the
service.

**Stage:** ✅ Shipped · **Owner:** core + dashboard + docs

## Done when

- [x] A profile bundles STT, reasoning, language and pipeline behaviour.
- [x] Sessions persist their profile and can override individual fields.
- [x] The runtime honours per-session engine choices and reasoning cadence.
- [x] The dashboard lists profiles with availability and missing requirements.
- [x] Every scenario has a documented profile and an automated check.
- [x] Operators can create and delete custom profiles from the dashboard.
- [x] A resource planner compares a stack's RAM, disk and CPU needs with the host.
- [x] Docs describe the catalog, pipeline modes and selection rules.

## Tasks

### PRO-1 · Profile registry — ✅

- [x] `Profile` dataclass with model stack, language, tuning and localized copy.
- [x] Ordered registry with stable ids and `get_profile`.
- [x] `profile_payload` incl. availability and missing requirements.
- [x] Add profiles as separate modules to keep review diffs small.

### PRO-2 · Profile-aware runtimes — ✅

- [x] Per-session `asr_engine` / `llm_engine` overrides (`auto` / real / mock).
- [x] Effective engine reporting per session, not just process defaults.
- [x] `reasoning_enabled` and `reason_every` in the ASR → reasoning trigger.
- [x] Manual reasoning blocked with a warning when disabled.
- [x] Engine swaps rebuild the session transcriber/reasoner.

### PRO-3 · Session resolution — ✅

- [x] `POST /api/sessions` accepts `profile`.
- [x] Explicit settings override profile fields.
- [x] `CTRA_PROFILE` selects the default; unknown ids fall back with a warning.
- [x] Basic profile validation and tests.

### PRO-4 · Dashboard gallery — ✅

- [x] Profiles page with pipeline badge, localized copy and stack details.
- [x] Availability, missing requirements and degraded start.
- [x] Start session directly from a card.
- [x] Session header profile chip and reasoning-off banner.
- [x] Settings expose reasoning on/off and every-N cadence.

### PRO-5 · Scenario coverage — ✅

- [x] Nine shipped profiles: balanced, low-latency, german-office, gemma-local,
      quality-review, gemma-quality, digest, capture-only, offline-demo.
- [x] Registry invariants, availability and language tests.
- [x] Capture-only WebSocket test (no reasoning).
- [x] Digest cadence test (every N utterances).
- [x] e2e profile gallery and offline demo run.

### PRO-6 · User-defined profiles — ✅

- [x] Create and delete profiles from the dashboard gallery.
- [x] Persist them in `<CTRA_DATA_DIR>/profiles.json` and reload on startup.
- [x] Validate ids and models, and keep built-in ids reserved.
- [x] Show custom profiles in the gallery with a "local" tag.
- [x] Document the schema and the REST endpoints.

### PRO-7 · Model preflight — ⏳ Next

- [ ] Offer "pull missing model" from the profile card when Ollama is present.
- [ ] Estimate disk size and warn before downloading large checkpoints.
- [ ] Cache preflight results per process.
- [ ] Show download progress without blocking the session list.

### PRO-8 · Per-profile prompts and action policy — 💭 Exploring

- [ ] Optional `system_prompt` and action allowlist per profile.
- [ ] Capture-only enforces an empty action policy structurally, not only by
      disabling reasoning.
- [ ] Preview the resulting policy in the settings panel.
- [ ] Add an ADR before shipping policy overrides.

### PRO-9 · Resource planner — ✅

- [x] Detect CPU, total/available RAM, free disk and GPU without extra packages.
- [x] Estimate Whisper, Ollama weights, KV cache, TTS and runtime overhead.
- [x] Return a comfortable/tight/insufficient verdict with warnings.
- [x] Show per-profile estimates on the gallery cards.
- [x] Add a Resources page with a live stack calculator.
- [x] Cover the estimator, custom profiles and endpoints with tests.

## Dependencies

- PRO-2 relies on the engine detection in T-02/T-03.
- PRO-5 extends T-06 quality gates and T-07 documentation.
- PRO-7 touches model management (TRA-7).

## Risks

| Risk | Mitigation |
| --- | --- |
| Profile implies "guaranteed" models but the host lacks them | Availability + missing list, honest degraded mode |
| Too many combinations confuse users | Curated catalog + scenario map |
| Profile ids leak into stored sessions | Stable ids, new id for breaking changes |
| Per-session mocks hide real engine failures | Effective-engine badges and runtime notes |
