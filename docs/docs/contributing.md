---
sidebar_position: 8
title: Contributing
description: Development loop, conventions and the pull-request checklist.
---

# Contributing

## Set up

```bash
npm install
uv sync --project services/core --group dev
make dev
```

## Useful commands

| Command | Purpose |
| --- | --- |
| `make dev` | Core + dashboard |
| `make dev-docs` | Docusaurus on :3001 |
| `make dev-site` | Marketing site on :4321 |
| `make test` | Python suite |
| `make test-e2e` | Playwright suite |
| `make lint` | Ruff + TypeScript |
| `make format` | Ruff formatter |
| `make build` | All production builds |

## Conventions

- **Python** — ruff with a 100-column limit. Type hints on public functions.
  Keep modules focused; async boundaries belong in `runtime.py`.
- **TypeScript** — strict mode, no unused locals. Network shapes live in
  `src/lib/protocol.ts`. Components do not call `fetch` directly; use `api.ts`
  or the `useSession` hook.
- **CSS** — one stylesheet per app, custom properties for tokens, no utility
  framework.
- **Commits** — conventional prefixes: `feat:`, `fix:`, `docs:`, `test:`,
  `chore:`. Keep the subject imperative and under 72 characters.
- **Docs** — behaviour changes update `docs/docs` and, when relevant, the
  matching roadmap file. Marketing copy lives in `apps/marketing`.

## Adding an engine

1. Implement the `Transcriber` or `Reasoner` protocol.
2. Add detection and fallback behaviour in `engines.py`.
3. Keep the mock path working; tests must not require downloads.
4. Document the env switch and failure mode in `configuration.md`.
5. Add an ADR if the choice constrains future work.

## Adding an action

1. Add the type and payload validation to `actions.py`.
2. Document it in `protocol.md` and the system prompt in `schemas.py`.
3. Add unit tests for accepted and rejected payloads.
4. Keep the surface boring: local writes only, no shell, no outbound network.

## Pull request checklist

- [ ] `make lint` passes.
- [ ] `make test` passes.
- [ ] `make test-e2e` passes for UI or pipeline changes.
- [ ] New behaviour is documented.
- [ ] Roadmap checkboxes reflect reality.
- [ ] No secrets, model binaries or `data/` files committed.
- [ ] Screenshots included for visible UI changes.

## Code of conduct

Be direct, assume good intent, and critique the code rather than the person.
This is a small project; kindness is cheaper than process.
