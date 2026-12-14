import { expect, test } from "@playwright/test";

test("models page reports a failed Ollama pull", async ({ page }) => {
  await page.route("**/api/models/pull", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: `${JSON.stringify({ type: "error", detail: "Ollama is not running" })}\n`,
    });
  });

  await page.goto("/models/reasoning");
  await expect(page.getByRole("tab", { name: "Reasoning" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  await page.getByLabel("Pull model").fill("qwen2.5:7b");
  await page.getByRole("button", { name: "Pull model" }).click();

  await expect(page.getByText("Could not install the model")).toBeVisible();
  await expect(page.getByText("Ollama is not running")).toBeVisible();
});

test("models page opens a recording preview for an STT size", async ({ page }) => {
  await page.goto("/models/stt");
  await expect(page).toHaveURL(/\/models\/stt$/);
  await page.getByTestId("preview-asr-base").click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("heading", { name: "Record with base" }),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Record" })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("models page records and transcribes a sample", async ({ page }) => {
  await page.goto("/models/stt");
  await page.getByTestId("preview-asr-base").click();

  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Record" }).click();
  await expect(dialog.getByRole("button", { name: "Stop" })).toBeVisible();
  await page.waitForTimeout(800);
  await dialog.getByRole("button", { name: "Stop" }).click();

  await expect(dialog.getByText("Transcript", { exact: true })).toBeVisible();
  await expect(dialog.getByText("mock · mock-asr-1")).toBeVisible();
});

test("models page previews an installed LLM with streaming chat", async ({ page }) => {
  await page.route("**/api/models", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.ollama_models = ["llama3.2:3b"];
    await route.fulfill({ response, json: body });
  });
  await page.route("**/api/models/capabilities?*", async (route) => {
    await route.fulfill({
      json: {
        model: "llama3.2:3b",
        available: true,
        capabilities: ["completion"],
        vision: false,
        audio: false,
      },
    });
  });
  await page.route("**/api/models/chat", async (route) => {
    const events = [
      { type: "start", engine: "mock", model: "mock-reasoner-1" },
      { type: "delta", text: "Hello from the " },
      { type: "delta", text: "mock preview." },
      { type: "done" },
    ];
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: `${events.map((event) => JSON.stringify(event)).join("\n")}\n`,
    });
  });

  await page.goto("/models/reasoning");
  await page.getByTestId("preview-llm-llama3.2:3b").click();

  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Chat with llama3.2:3b" }),
  ).toBeVisible();
  await dialog.getByPlaceholder("Message the model…").fill("Hello");
  await dialog.getByRole("button", { name: "Send" }).click();

  await expect(dialog.getByText("Hello from the mock preview.")).toBeVisible();
  await expect(dialog.getByText("mock · mock-reasoner-1")).toBeVisible();
});

test("models page shows rich reasoning and supporting model metadata", async ({ page }) => {
  await page.goto("/models/reasoning");
  await expect(page).toHaveURL(/\/models\/reasoning$/);
  await expect(page.getByText("qwen3.5:4b", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("granite4.2:3b", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("granite4.2:3b").first()).toBeVisible();
  await page.getByRole("tab", { name: /Embeddings & support/ }).click();
  await expect(page).toHaveURL(/\/models\/support$/);
  await expect(page.locator(".model-panel")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Embeddings, speech support & voice candidates" }),
  ).toBeVisible();
  await expect(page.getByText("Qwen3-Embedding-0.6B")).toBeVisible();
  await expect(page.getByText("Silero VAD")).toBeVisible();
});

test("models support tab filters, searches and groups models", async ({ page }) => {
  await page.goto("/models/support");
  await expect(page).toHaveURL(/\/models\/support$/);
  const search = page.getByLabel("Search supporting models");
  await search.fill("Qwen3-Embedding-0.6B");
  await expect(page.locator(".model-row", { hasText: "Qwen3-Embedding-0.6B" })).toHaveCount(1);
  await expect(page.getByText("Silero VAD")).toHaveCount(0);
  await search.fill("");
  await page.getByRole("button", { name: "Filter models" }).click();
  await page.getByRole("option", { name: /Installable via Ollama/ }).click();
  await expect(page.getByText("Qwen3-Embedding-0.6B")).toBeVisible();
  await expect(page.getByText("Silero VAD")).toHaveCount(0);
  await page.getByRole("button", { name: "Filter models" }).click();
  await page.getByRole("option", { name: /All/ }).click();
  await page.getByRole("button", { name: "Group by" }).click();
  await page.getByRole("option", { name: "Status" }).click();
  await expect(
    page.locator(".model-supporting-group .model-subhead", { hasText: "Candidate" }),
  ).toBeVisible();
  await expect(page.getByText("Silero VAD")).toBeVisible();
});

test("models page rows open a detail sidebar with the first row selected", async ({
  page,
}) => {
  await page.goto("/models/stt");
  const detail = page.getByTestId("model-detail");
  await expect(detail).toBeVisible();
  await expect(page.locator(".model-row.is-selected")).toHaveCount(1);
  await page
    .locator(".model-row")
    .filter({ has: page.locator("code", { hasText: /^base$/ }) })
    .click();
  await expect(detail).toContainText("base");
  await expect(detail).toContainText("Whisper base");

  await page.goto("/models/reasoning");
  await expect(detail).toBeVisible();
  await expect(page.locator(".model-row.is-selected")).toHaveCount(1);
  await page
    .locator(".model-row")
    .filter({ has: page.locator("code", { hasText: /^qwen3.5:4b$/ }) })
    .first()
    .click();
  await expect(detail).toContainText("qwen3.5:4b");
  await expect(detail).toContainText("Apache 2.0");

  await page.goto("/models/tts");
  await expect(detail).toBeVisible();
  await expect(page.locator(".model-row.is-selected")).toHaveCount(1);
  await expect(detail).toContainText("mock");

  await page.goto("/models/support");
  await expect(detail).toBeVisible();
  await expect(page.locator(".model-row.is-selected")).toHaveCount(1);
  await page.locator(".model-row", { hasText: "Silero VAD" }).click();
  await expect(detail).toContainText("Silero VAD");
  await expect(detail).toContainText("MIT");
});

test("models page tab routes switch between model sections", async ({ page }) => {
  await page.goto("/models");
  await expect(page).toHaveURL(/\/models\/overview$/);
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("heading", { level: 1, name: "Models" })).toBeVisible();
  await expect(page.locator(".model-stats")).toBeVisible();
  await page.getByRole("tab", { name: /Speech-to-text/ }).click();
  await expect(page).toHaveURL(/\/models\/stt$/);
  await expect(page.getByRole("heading", { level: 1, name: "Models" })).toHaveCount(0);
  await expect(page.locator(".model-stats")).toHaveCount(0);
  await page.getByRole("tab", { name: "Reasoning" }).click();
  await expect(page).toHaveURL(/\/models\/reasoning$/);
  await expect(page.getByRole("heading", { name: "Reasoning", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: /Voice output/ }).click();
  await expect(page).toHaveURL(/\/models\/tts$/);
  await expect(page.getByRole("heading", { name: "Voice output" })).toBeVisible();
  await page.getByRole("tab", { name: /Embeddings & support/ }).click();
  await expect(page).toHaveURL(/\/models\/support$/);
  await expect(
    page.getByRole("heading", { name: "Embeddings, speech support & voice candidates" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Overview" }).click();
  await expect(page).toHaveURL(/\/models\/overview$/);
  await expect(page.getByRole("heading", { level: 1, name: "Models" })).toBeVisible();
});

test("models page speaks a sample with a TTS voice", async ({ page }) => {
  await page.goto("/models/tts");
  await page.getByTestId("preview-tts-mock").click();

  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Voice preview · mock" }),
  ).toBeVisible();
  await dialog.getByPlaceholder("Text to speak…").fill("Preview this local voice");
  await dialog.getByRole("button", { name: "Speak" }).click();

  await expect(dialog.getByText("mock · mock-tts-1")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Play again" })).toBeVisible();
});
