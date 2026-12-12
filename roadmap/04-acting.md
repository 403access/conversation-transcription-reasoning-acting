---
sidebar_position: 4
title: "T-04 · Act"
description: A deliberately small, validated action surface.
---

# T-04 · Act

**Goal:** let the model change local state in useful, inspectable ways without
granting it arbitrary execution. Every action is validated, persisted and
reported back to the UI.

**Stage:** ✅ Shipped (notes and tasks) · **Owner:** core + dashboard

## Done when

- [x] The model can create notes and follow-up tasks.
- [x] Unknown types and invalid payloads are rejected and recorded.
- [x] Each action has a visible receipt and a linked artifact.
- [x] No action can run a shell command or make an outbound request.
- [x] Actions appear in the session export.

## Tasks

### ACT-1 · Action executor — ✅

- [x] Allowlist: `note.add`, `task.create`.
- [x] Payload validation with length limits.
- [x] Persist `proposed` → `executed`/`rejected` with a result object.
- [x] Link artifacts to the action and reasoning pass.
- [x] Broadcast `action.proposed` and `action.executed`.

### ACT-2 · Artifact store — ✅

- [x] Notes and tasks stored in SQLite with JSON payloads.
- [x] Task status defaults to `todo`.
- [x] Artifacts listed in the dashboard and Markdown export.

### ACT-3 · Task lifecycle — ⏳ Next

- [ ] `task.update` action limited to changing status by artifact id.
- [ ] Dashboard toggles for todo/doing/done.
- [ ] Preserve an audit trail of status changes.
- [ ] Export reflects the current status.

### ACT-4 · Approval modes — ⏳ Next

- [ ] `auto` (current), `confirm` and `off` policies per session.
- [ ] `confirm` emits `action.proposed` and waits for
      `control.approve_action` / `control.reject_action`.
- [ ] Timeout rejects pending actions after 60 s.
- [ ] Dashboard shows an approval queue with diffs.
- [ ] Tests cover approve, reject and timeout paths.

### ACT-5 · Policy engine — ⏳ Next

- [ ] Per-session allowlist of action types.
- [ ] Per-pass rate limit (currently a hardcoded four).
- [ ] Reject payloads containing secrets or oversized text with a clear reason.
- [ ] Expose the effective policy in the dashboard.

### ACT-6 · Local connectors — 💭 Exploring

- [ ] Append notes to a user-chosen Markdown file (opt-in, path allowlist).
- [ ] Write tasks to a local JSON file or a trivial HTTP hook on loopback.
- [ ] Require explicit configuration plus approval mode for every connector.
- [ ] Document the threat model before implementation.

### ACT-7 · Speech output — ✅ Shipped

- [x] Local TTS (`say` on macOS, `espeak-ng` on Linux, deterministic mock)
  triggered by automatic reasoning and `control.speak`.
- [x] Generation-based queue and cancel semantics: a newer reply, Stop or Voice
  off invalidates the in-flight synthesis.
- [x] Mute control, per-session voice settings and a replay button per reply.
- [x] `speech.*` events, `tts.status`, `/api/sessions/{id}/speak` and voice-aware
  settings in the dashboard.
- [x] Unit, WebSocket and Playwright coverage, including German voice output and
  two-client fan-out.
- [ ] Streaming audio chunks and acoustic barge-in remain future work.

### ACT-8 · Undo and audit — ⏳ Next

- [ ] Reverse note/task creation within the session.
- [ ] Immutable action log with actor (`model`, `operator`) and timestamps.
- [ ] Dashboard history view filtered by action type.

## Non-goals

- Arbitrary code execution.
- Silent outbound network calls.
- Actions that spend money or send messages on the user's behalf without an
  explicit, per-action confirmation.

## Risks

| Risk | Mitigation |
| --- | --- |
| Model proposes harmful or surprising actions | Tiny allowlist, receipts, approval mode |
| Artifact spam in long sessions | Rate limits and deduplication (ACT-5) |
| Connectors expand the attack surface | ADR, allowlists, loopback-only defaults |
