---
sidebar_position: 7
title: "T-07 · Ship"
description: Docs, marketing site, GitHub Pages and a releasable artifact.
---

# T-07 · Ship

**Goal:** make CTRA understandable and installable without a guide from the
author, and publish docs and marketing from `main` automatically.

**Stage:** 🚧 In progress · **Owner:** docs + release

## Done when

- [x] README explains the project, setup and layout.
- [x] Docusaurus covers architecture, protocol, configuration and testing.
- [x] A static marketing site explains the product.
- [x] GitHub Pages deploys both the site and docs on every push to `main`.
- [ ] A tagged release can be installed and run from a clean machine.
- [ ] Contribution and security policies exist.

## Tasks

### SHIP-1 · Documentation — ✅

- [x] Introduction, getting started, configuration.
- [x] Architecture and WebSocket protocol with diagrams.
- [x] Testing and troubleshooting.
- [x] ADRs for local-first inference and the single socket.
- [x] Roadmap (this folder) rendered inside the docs.
- [ ] API reference generated from OpenAPI.
- [ ] Short three-minute demo video or animated GIF.

### SHIP-2 · Marketing site — ✅

- [x] Astro static site with base-path support.
- [x] Hero, pipeline, features, roadmap, quickstart, privacy sections.
- [x] Links to docs and GitHub; responsive and reduced-motion aware.
- [ ] OG image per major page.
- [ ] Lighthouse check in CI (performance, accessibility, SEO).

### SHIP-3 · GitHub Pages — ✅

- [x] `pages.yml` builds the site at `/<repo>/` and docs at `/<repo>/docs/`.
- [x] Pages enabled with workflow builds.
- [x] Single artifact, no gh-pages branch.
- [ ] Custom domain with HTTPS.
- [ ] Preview deployments for pull requests (optional).

### SHIP-4 · Release packaging — ⏳ Next

- [ ] Decide the distribution: Docker Compose, `uvx`, or a signed desktop
      bundle.
- [ ] Add a `compose.yml` with core + dashboard and a volume for `data/`.
- [ ] Publish versioned release notes from conventional commits.
- [ ] Smoke test install on a clean macOS and Linux machine.
- [ ] Document hardware expectations and model download sizes.

### SHIP-5 · Repository hygiene — ⏳ Next

- [ ] Issue templates (bug, feature, engine support).
- [ ] Pull-request template with the contributor checklist.
- [ ] `SECURITY.md` and a private reporting path.
- [ ] `CODE_OF_CONDUCT.md`.
- [ ] Dependabot for npm, uv and GitHub Actions.
- [ ] Branch protection: required CI checks on `main`.

### SHIP-6 · First-run experience — ⏳ Next

- [ ] First-launch checklist in the dashboard: mic, engine, model.
- [ ] Detect missing Ollama/whisper and link the exact command.
- [ ] A one-click "demo with mock engines" path for evaluation.
- [ ] Measure time-to-first-transcript in manual QA.

### SHIP-8 · German documentation and site — ✅

- [x] German and multilingual setup guide in Docusaurus.
- [x] German marketing landing page with an EN/DE switch.
- [x] README, configuration and testing docs reflect German defaults.
- [x] German end-to-end test documented.
- [ ] Full docs translation through Docusaurus i18n.
- [ ] German screenshots/GIF in the quickstart.

### SHIP-7 · Community — 💭 Exploring

- [ ] Discussion category for engine/GPU reports.
- [ ] Example action connector contributed by the community.
- [ ] Roadmap voting or a public issue board.
- [ ] Docs translations (at least German) once the surface is stable.

## Release checklist

- [ ] CI green on `main`.
- [ ] Version bumped and changelog written.
- [ ] Docs built with the production base URL.
- [ ] Pages deployment verified.
- [ ] Fresh-clone quickstart tested.
- [ ] Roadmap statuses reflect the release.

## Risks

| Risk | Mitigation |
| --- | --- |
| Base-path bugs only appear on Pages | Build with production env in CI |
| Docs drift from the protocol | Same-PR rule and contract snapshots |
| Packaging fragments the project | Choose one supported path first |
