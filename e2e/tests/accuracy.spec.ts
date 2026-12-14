import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const dataDir = path.join(root, "services", "core", ".data-e2e");

function seedEvaluation() {
  const fixture = (id: string, profile: string, title: string) => ({
    id,
    profile,
    language: "en",
    duration_s: 44.7,
    source: { title, year: 1952, license: "public domain (US)" },
    notes: "seeded for the dashboard spec",
  });
  const row = (id: string, model: string, wer: number) => ({
    fixture: id,
    profile: "clean",
    model,
    engine: "faster-whisper",
    language: "en",
    wer,
    p50_ms: 900,
    p95_ms: 1200,
    realtime_factor: 9.0,
    segments: 6,
    words: 170,
    reference_words: 176,
    transcript: `${model} transcript`,
    reference: "Reference words for the seeded clip.",
    error: null,
  });

  const result = {
    generated_at: "2026-12-13T01:24:00+00:00",
    host: { platform: "test", machine: "arm64", cpus: 8 },
    fixtures: [
      fixture("clean-interrogation", "clean", "Kansas City Confidential (1952)"),
      fixture("accented-kindler", "accented", "The Stranger (1946)"),
    ],
    models: ["small", "large-v3-turbo"],
    rows: [
      row("clean-interrogation", "small", 0.102),
      row("clean-interrogation", "large-v3-turbo", 0.091),
      row("accented-kindler", "small", 0.296),
      row("accented-kindler", "large-v3-turbo", 0.227),
    ],
    summary: [
      {
        model: "small",
        engine: "faster-whisper",
        fixtures: 2,
        wer: 0.199,
        p95_ms: 4200,
        mean_realtime_factor: 3.0,
        failures: 0,
      },
      {
        model: "large-v3-turbo",
        engine: "faster-whisper",
        fixtures: 2,
        wer: 0.159,
        p95_ms: 9100,
        mean_realtime_factor: 0.8,
        failures: 0,
      },
    ],
  };

  const target = path.join(dataDir, "evals", "asr.json");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(result, null, 2));
}

test.beforeAll(() => {
  seedEvaluation();
});

test("accuracy page shows the stored evaluation and audio clips", async ({ page, request }) => {
  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  const catalog = await (await request.get("/api/eval/asr/fixtures")).json();
  await page.goto("/accuracy");

  await expect(page).toHaveURL(/\/accuracy\/asr\/overview$/);
  await expect(page.getByRole("heading", { name: "ASR accuracy" })).toBeVisible();
  await expect(page.getByTestId("eval-meta")).toContainText("arm64");

  const table = page.locator(".accuracy-table");
  await expect(table.getByText("large-v3-turbo")).toBeVisible();
  await expect(table.getByText("BEST")).toBeVisible();
  const modelDetail = page.locator(".accuracy-model-detail");
  await expect(modelDetail).toContainText("tiny");
  await page.locator(".accuracy-model-table tbody tr", { hasText: "parakeet-tdt-0.6b-v3" }).click();
  await expect(modelDetail).toContainText("parakeet-tdt-0.6b-v3");

  await expect(page.locator(".accuracy-table abbr").first()).toHaveAttribute("title", /Word error rate/);
  const glossary = page.locator(".accuracy-glossary");
  await expect(glossary).toContainText("WER");
  await glossary.locator("summary").click();
  await expect(glossary).toContainText("Real-time factor");
  await page.getByRole("tab", { name: /Analysis/ }).click();
  await expect(page).toHaveURL(/\/accuracy\/asr\/analysis$/);
  await expect(page.locator(".accuracy-insights")).toBeVisible();
  await page.locator(".accuracy-insight-control select").selectOption("speakers");
  await expect(page.getByText("WER by Speakers")).toBeVisible();

  await page.getByRole("tab", { name: /Content/ }).click();
  await expect(page).toHaveURL(/\/accuracy\/asr\/content$/);
  const cards = page.locator(".accuracy-card");
  const firstPage = Math.min(catalog.length, 12);
  await expect(cards).toHaveCount(firstPage);
  expect(catalog.length).toBeGreaterThan(firstPage);

  const pagination = page.getByRole("navigation", { name: "Catalog pages" });
  await expect(pagination).toBeVisible();
  await pagination.getByRole("button", { name: "Next" }).click();
  await expect(
    pagination.getByRole("button", { name: "Page 2", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(cards).toHaveCount(firstPage);

  await page.getByLabel("Search clips").fill("Kansas City Confidential");
  await expect(cards).toHaveCount(1);
  const kansas = page.locator(".accuracy-card", { hasText: "Kansas City Confidential" });
  await expect(kansas).toContainText("9.1%");
  await expect(kansas.locator("img.accuracy-card-thumb")).toHaveAttribute(
    "src",
    /\/api\/eval\/asr\/fixtures\/clean-interrogation\/thumbnail$/,
  );


  await kansas.click();
  const detail = page.getByTestId("fixture-detail");
  await expect(detail).toBeVisible();
  await expect(detail.locator("audio")).toHaveAttribute(
    "src",
    /\/api\/eval\/asr\/fixtures\/clean-interrogation\/audio$/,
  );
  await expect(detail).toContainText("Kansas City Confidential");
  await expect(detail).toContainText("It's odd that you'd stop");
  await expect(detail).toContainText("Human reference");
  await page.keyboard.press("Escape");
  await expect(detail).toBeHidden();
});

test("accuracy catalog filters clips and opens a pushed-in detail sidebar", async ({
  page,
  request,
}) => {
  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  const catalog = await (await request.get("/api/eval/asr/fixtures")).json();
  await page.goto("/accuracy");
  await page.getByRole("tab", { name: /Content/ }).click();

  const cards = page.locator(".accuracy-card");
  await expect(cards).toHaveCount(Math.min(catalog.length, 12));

  await page.getByRole("button", { name: /1950s/ }).click();
  const fifties = catalog.filter((fixture: { content?: { year?: number } }) => {
    const year = fixture.content?.year;
    return year !== undefined && year >= 1950 && year < 1960;
  });
  await expect(cards).toHaveCount(fifties.length);

  const first = cards.first();
  await first.click();
  const detail = page.getByTestId("fixture-detail");
  await expect(detail).toBeVisible();
  await expect(detail).toContainText("Duration");
  await expect(detail).toContainText("Speakers");
  await expect(detail).toContainText("Transcripts");

  await page.getByRole("button", { name: "Close details" }).click();
  await expect(detail).toBeHidden();
});

test("accuracy page streams the run log while evaluating", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));

  const events = [
    {
      type: "start",
      models: ["small"],
      fixtures: [],
    },
    {
      type: "fixture",
      fixture: "clean-interrogation",
      index: 7,
      total: 7,
      rows: [
        {
          fixture: "clean-interrogation",
          profile: "clean",
          model: "small",
          engine: "faster-whisper",
          language: "en",
          wer: 0.091,
          p50_ms: 900,
          p95_ms: 1200,
          realtime_factor: 3.1,
          segments: 6,
          words: 170,
          reference_words: 176,
          transcript: "small transcript",
          reference: "Reference words for the seeded clip.",
          error: null,
        },
      ],
    },
    {
      type: "done",
      result: {
        generated_at: "2026-12-13T01:24:00+00:00",
        host: { machine: "arm64" },
        fixtures: [],
        models: ["small"],
        rows: [],
        summary: [],
      },
    },
  ];

  await page.route("**/api/eval/asr", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: `${events.map((event) => JSON.stringify(event)).join("\n")}\n`,
    });
  });

  await page.goto("/accuracy");
  await page.getByRole("tab", { name: /Analysis/ }).click();
  const log = page.getByTestId("eval-log");
  await expect(log).toContainText("Run log");
  await expect(log).toContainText("Run the evaluation to stream");
  await page.getByRole("tab", { name: /Overview/ }).click();
  await page.getByTestId("eval-run").click();
  await page.getByRole("tab", { name: /Analysis/ }).click();

  await expect(log.getByTestId("eval-log-item")).toHaveCount(3);
  await expect(log).toContainText("Evaluation started");
  await expect(log).toContainText("Kansas City Confidential");
  await expect(log).toContainText("WER 9.1%");
  await expect(log).toContainText("Evaluation finished");
});

test("accuracy page shows external run progress in the selected model sidebar", async ({
  page,
}) => {
  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "de"));
  await page.route("**/api/eval/asr/status", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        running: true,
        models: ["small", "large-v3-turbo", "base"],
        completed: ["small"],
        current: "large-v3-turbo",
        queued: ["base"],
        progress: {
          "large-v3-turbo": {
            done: 1,
            total: 3,
            duration_s: 44.7,
            total_duration_s: 89.4,
          },
        },
        rows: [
          {
            fixture: "clean-interrogation",
            profile: "clean",
            model: "large-v3-turbo",
            engine: "faster-whisper",
            language: "en",
            wer: 0.091,
            p50_ms: 900,
            p95_ms: 1200,
            realtime_factor: 3.1,
            segments: 6,
            words: 170,
            reference_words: 176,
            transcript: "large-v3-turbo transcript",
            reference: "Reference words for the seeded clip.",
            error: null,
          },
        ],
      }),
    }),
  );
  await page.goto("/accuracy");
  const row = page.locator(".accuracy-model-table tbody tr", { hasText: "large-v3-turbo" });
  await expect(row.locator(".accuracy-run-state.state-running")).toBeVisible();
  await row.click();

  const detail = page.locator(".accuracy-model-detail");
  await expect(detail).toContainText("large-v3-turbo");
  await expect(detail.locator(".accuracy-run-state.state-running")).toBeVisible();
  const progress = detail.getByTestId("model-detail-progress");
  await expect(progress).toBeVisible();
  await expect(progress).toContainText("Clip 1 von 3");
  await expect(progress).toContainText("Audio");
  await expect(progress.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  const runningRows = detail.getByTestId("model-detail-row");
  await expect(runningRows).toHaveCount(1);
  await expect(runningRows.first()).toContainText("Kansas City Confidential (1952)");
  await expect(runningRows.first()).toContainText("9.1%");

  const finishedRow = page.locator(".accuracy-model-table tbody tr", { hasText: "small" });
  await expect(finishedRow.locator(".accuracy-run-state.state-done")).toBeVisible();
  await finishedRow.click();
  await expect(detail).toContainText("small");
  await expect(detail.locator(".accuracy-run-state.state-done")).toBeVisible();
  await expect(detail.getByTestId("model-detail-progress")).toContainText(/Clip 2 von \d+/);
  const finishedRows = detail.getByTestId("model-detail-row");
  await expect(finishedRows).toHaveCount(2);
  await expect(finishedRows.filter({ hasText: "The Stranger (1946)" })).toBeVisible();
});

test("accuracy page filters and groups the ASR catalog", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto("/accuracy");
  await page.getByRole("tab", { name: /Content/ }).click();
  await expect(page.locator("#accuracy-filter-source")).toBeVisible();
  await page.locator("#accuracy-filter-group").selectOption("profile");
  await expect(page.locator(".accuracy-group-head").first()).toContainText("clean");
  await page.getByLabel("Search clips").fill("Kansas City Confidential");
  await expect(page.locator(".accuracy-card")).toHaveCount(1);
  await expect(page.locator(".accuracy-group-head").first()).toContainText("clean");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.locator("#accuracy-filter-group").selectOption("language");
  await expect(page.locator(".accuracy-group-head").first()).toBeVisible();
});

test("reasoning accuracy filters and groups scenarios", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto("/accuracy");
  await page.locator(".accuracy-mode-button", { hasText: "Reasoning accuracy" }).click();
  await expect(page).toHaveURL(/\/accuracy\/reasoning\/models$/);
  await page.getByRole("tab", { name: "Scenarios" }).click();
  await expect(page).toHaveURL(/\/accuracy\/reasoning\/scenarios$/);
  await expect(page.locator(".reasoning-fixture-card")).toHaveCount(9);
  await page.locator("#reasoning-filter-language").selectOption("de");
  await expect(page.locator(".reasoning-fixture-card")).toHaveCount(5);
  await page.locator("#reasoning-filter-action").selectOption("note");
  await expect(page.locator(".reasoning-fixture-card")).toHaveCount(1);
  await page.locator("#reasoning-search").fill("budget");
  await expect(page.locator(".reasoning-fixture-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.locator("#reasoning-filter-group").selectOption("language");
  await expect(page.locator(".reasoning-group-head")).toHaveCount(2);
  await page.locator("#reasoning-filter-group").selectOption("action");
  await expect(page.locator(".reasoning-group-head").first()).toBeVisible();
});

test("accuracy page formats structured API errors readably", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "de"));
  await page.route("**/api/eval/asr", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fulfill({
      status: 422,
      contentType: "application/json",
      body: JSON.stringify({
        detail: [
          {
            loc: ["body", "models"],
            msg: "List should have at most 8 items after validation",
            type: "too_long",
          },
        ],
      }),
    });
  });
  await page.goto("/accuracy");
  await page.getByTestId("eval-run").click();
  const banner = page.locator(".banner-error");
  await expect(banner).toContainText("body.models: List should have at most 8 items");
  await expect(banner).not.toContainText("[object Object]");
});

test("accuracy page runs the reasoning evaluation", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto("/accuracy");
  await page.locator(".accuracy-mode-button", { hasText: "Reasoning accuracy" }).click();
  await expect(page).toHaveURL(/\/accuracy\/reasoning\/models$/);
  await expect(page.getByRole("heading", { name: "Reasoning accuracy" })).toBeVisible();
  await expect(page.getByTestId("reasoning-eval-run")).toBeEnabled();
  await page.getByTestId("reasoning-eval-run").click();
  const table = page.locator(".accuracy-model-table");
  await expect(table.getByText("mock-reasoner-1")).toBeVisible({ timeout: 30000 });
  await expect(page.locator(".reasoning-score").first()).toBeVisible();
  await page.getByRole("tab", { name: "Scenarios" }).click();
  await expect(page).toHaveURL(/\/accuracy\/reasoning\/scenarios$/);
  await expect(page.locator(".reasoning-fixture-card")).toHaveCount(9);
  await page.getByRole("tab", { name: "Models" }).click();
  await expect(page).toHaveURL(/\/accuracy\/reasoning\/models$/);
});

test("accuracy page renders in German", async ({ page, request }) => {
  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "de"));
  const response = await request.get("/api/eval/asr/fixtures");
  expect(response.ok()).toBeTruthy();
  const catalog = await response.json();

  await page.goto("/accuracy");
  await expect(page.getByRole("heading", { name: "ASR-Genauigkeit" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Inhalt" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Analyse" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Überblick" })).toBeVisible();
  await page.getByRole("tab", { name: "Inhalt" }).click();
  await expect(page.locator(".accuracy-card")).toHaveCount(Math.min(catalog.length, 12));
  await expect(page.getByRole("navigation", { name: "Katalogseiten" })).toBeVisible();
});
