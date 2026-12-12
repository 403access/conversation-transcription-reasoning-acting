#!/usr/bin/env node
/**
 * Capture visual proof of the session time-range component.
 *
 * The dashboard and core must already be running. The script discovers the
 * most recent session that has utterances (or accepts --session). It then
 * writes a full, trimmed and mobile screenshot to an ignored directory.
 *
 * Usage:
 *   npm run capture:time-range --workspace @ctra/e2e
 *   npm run capture:time-range --workspace @ctra/e2e -- --url http://127.0.0.1:4180
 *   CTRA_SESSION_ID=s_... node e2e/scripts/capture_time_range.mjs --lang de
 *
 * Flags: --url <dashboard>, --session <id>, --out <dir>, --lang en|de, --headed
 */

import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultOut = path.resolve(here, "..", "test-results", "time-range");

const args = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const arg = process.argv[index];
  if (!arg.startsWith("--")) continue;
  const [key, inline] = arg.slice(2).split("=");
  const next = process.argv[index + 1];
  const value = inline ?? (next && !next.startsWith("--") ? process.argv[++index] : "");
  args.set(key, value);
}

const baseUrl = (
  args.get("url") ??
  process.env.CTRA_DASHBOARD_URL ??
  "http://127.0.0.1:4180"
).replace(/\/$/, "");
const outDir = path.resolve(
  args.get("out") ?? process.env.CTRA_CAPTURE_OUT ?? defaultOut,
);

async function discoverSession() {
  const response = await fetch(`${baseUrl}/api/sessions`);
  if (!response.ok) {
    throw new Error(`${baseUrl}/api/sessions returned ${response.status}. Is the core running?`);
  }
  const sessions = await response.json();
  const withAudio = sessions.find((session) => (session.utterance_count ?? 0) > 0);
  if (!withAudio) {
    throw new Error(
      "No session with utterances found. Speak into a session first or pass --session <id>.",
    );
  }
  return withAudio.id;
}

async function dragHandle(page, testId, fraction) {
  const range = await page.getByTestId("time-range").boundingBox();
  const handle = await page.getByTestId(testId).boundingBox();
  if (!range || !handle) throw new Error(`Could not measure ${testId}`);

  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(range.x + range.width * fraction, y, { steps: 12 });
  await page.mouse.up();
}

async function rangeValue(page) {
  return page.evaluate(() => {
    const start = document.querySelector('[data-testid="time-range-start"]');
    const end = document.querySelector('[data-testid="time-range-end"]');
    return {
      start: Number(start?.getAttribute("aria-valuenow") ?? 0),
      end: Number(end?.getAttribute("aria-valuenow") ?? 0),
    };
  });
}

function clock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

const sessionId =
  args.get("session") ??
  process.env.CTRA_SESSION_ID ??
  (await discoverSession());

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ headless: !args.has("headed") });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1200 },
  deviceScaleFactor: 2,
});

await page.addInitScript(
  (language) => window.localStorage.setItem("ctra.lang", language),
  args.get("lang") ?? "en",
);
await page.goto(`${baseUrl}/sessions/${sessionId}`, { waitUntil: "networkidle" });
await page.getByTestId("time-range").waitFor();
await page.waitForTimeout(500);

await page.screenshot({ path: path.join(outDir, "time-range-full.png"), fullPage: true });

await dragHandle(page, "time-range-start", 0.18);
await dragHandle(page, "time-range-end", 0.62);
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(outDir, "time-range-trimmed.png"), fullPage: true });

const selected = await rangeValue(page);
if (selected.end <= selected.start) {
  throw new Error("The range did not change after dragging. Is the dashboard running the latest build?");
}

await page.setViewportSize({ width: 430, height: 1000 });
await page.waitForTimeout(350);
await page.screenshot({ path: path.join(outDir, "time-range-mobile.png"), fullPage: true });

await browser.close();

console.log(`session ${sessionId}`);
console.log(`selection ${clock(selected.start)} – ${clock(selected.end)} (${clock(selected.end - selected.start)})`);
console.log(`screenshots ${outDir}`);
