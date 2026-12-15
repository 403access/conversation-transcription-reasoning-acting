import { expect, test } from "@playwright/test";

const CORE = process.env.CTRA_E2E_CORE_URL ?? "http://127.0.0.1:8790";

test("health reports deterministic mock engines", async ({ request }) => {
  const response = await request.get(`${CORE}/api/health`);
  expect(response.ok()).toBeTruthy();
  const body = await response.json();
  expect(body.status).toBe("ok");
  expect(body.engines.asr.engine).toBe("mock");
  expect(body.engines.llm.engine).toBe("mock");
  expect(body.engines.tts.engine).toBe("mock");
  expect(body.engines.tts.voices[0].name).toBe("mock");
});

test("session REST contract: create, read, export, delete", async ({ request }) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "e2e contract" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();
  expect(session.id).toMatch(/^s_/);

  const listed = await request.get(`${CORE}/api/sessions`);
  const ids = (await listed.json()).map((item: { id: string }) => item.id);
  expect(ids).toContain(session.id);

  const detail = await request.get(`${CORE}/api/sessions/${session.id}`);
  expect(detail.ok()).toBeTruthy();
  const snapshot = await detail.json();
  expect(snapshot.session.title).toBe("e2e contract");
  expect(snapshot.utterances).toEqual([]);

  const exported = await request.get(`${CORE}/api/sessions/${session.id}/export`);
  expect(await exported.text()).toContain("# e2e contract");

  const removed = await request.delete(`${CORE}/api/sessions/${session.id}`);
  expect(removed.status()).toBe(204);
  expect((await request.get(`${CORE}/api/sessions/${session.id}`)).status()).toBe(404);
});

test("websocket streams audio into transcript, reasoning and action artifacts", async ({
  page,
}) => {
  await page.goto("/sessions");
  await expect(page.getByRole("heading", { level: 1, name: "Sessions" })).toBeVisible();

  await page.getByRole("button", { name: "New session" }).click();
  await expect(page).toHaveURL(/\/sessions\/s_/);

  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByRole("button", { name: "Stop listening" })).toBeVisible();

  await expect(page.getByTestId("transcript-item").first()).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("reasoning-entry").first()).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("action-item").first()).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("artifact-item").first()).toBeVisible({ timeout: 25_000 });

  const transcriptText = await page.getByTestId("transcript-item").first().innerText();
  expect(transcriptText.length).toBeGreaterThan(10);

  await page.getByRole("button", { name: "Stop listening" }).click();
  await expect(page.getByRole("button", { name: "Start listening" })).toBeVisible();
});

test("session settings round-trip through the socket", async ({ page, request }) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "e2e settings" },
  });
  const session = await created.json();

  await page.goto(`/sessions/${session.id}`);
  await expect(page.getByRole("heading", { name: "e2e settings" })).toBeVisible();

  await page.getByRole("tab", { name: "Settings" }).click();
  const contextInput = page.getByLabel("Context utterances");
  await contextInput.fill("3");
  const chunkInput = page.getByLabel("Audio chunk interval (ms)");
  await chunkInput.fill("50");
  await page.getByRole("button", { name: "Apply" }).click();

  await expect
    .poll(async () => {
      const detail = await request.get(`${CORE}/api/sessions/${session.id}`);
      const body = await detail.json();
      return body.session.settings.context_utterances;
    })
    .toBe(3);

  await expect
    .poll(async () => {
      const detail = await request.get(`${CORE}/api/sessions/${session.id}`);
      const body = await detail.json();
      return body.session.settings.audio_chunk_ms;
    })
    .toBe(50);

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("German UI and German reasoning end-to-end", async ({ page, request }) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: {
      title: "Deutsch testen",
      settings: { asr_language: "de", auto_reason: true },
    },
  });
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "de"));
  await page.goto(`/sessions/${session.id}`);

  await expect(page.getByRole("heading", { name: "Deutsch testen" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Zuhören starten" })).toBeVisible();

  await page.getByRole("button", { name: "Zuhören starten" }).click();
  await expect(page.getByRole("button", { name: "Zuhören stoppen" })).toBeVisible();

  const transcript = page.getByTestId("transcript-item").first();
  await expect(transcript).toBeVisible({ timeout: 25_000 });
  await expect(transcript).toContainText("Erinnere mich");

  const reasoning = page.getByTestId("reasoning-entry").first();
  await expect(reasoning).toBeVisible({ timeout: 25_000 });
  await expect(reasoning).toContainText("Unterhaltung bleibt lokal");

  await expect(page.getByTestId("action-item").first()).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("artifact-item").first()).toBeVisible({ timeout: 25_000 });

  await page.getByRole("button", { name: "Zuhören stoppen" }).click();
  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("profiles endpoint describes the full stack lineup", async ({ request }) => {
  const response = await request.get(`${CORE}/api/profiles`);
  expect(response.ok()).toBeTruthy();
  const body = await response.json();

  expect(body.default).toBe("balanced");
  expect(body.profiles.map((profile: { id: string }) => profile.id)).toEqual([
    "balanced",
    "apple-speech",
    "low-latency",
    "german-office",
    "parakeet",
    "gemma-local",
    "quality-review",
    "gemma-quality",
    "qwen-local",
    "granite-german",
    "digest",
    "capture-only",
    "offline-demo",
  ]);

  const offline = body.profiles.find((profile: { id: string }) => profile.id === "offline-demo");
  expect(offline.available).toBe(true);
  expect(offline.stack.asr_engine).toBe("mock");

  const balanced = body.profiles.find((profile: { id: string }) => profile.id === "balanced");
  expect(balanced.available).toBe(false);
  expect(balanced.missing.length).toBeGreaterThan(0);
});

test("starts an offline demo session from the profiles page", async ({ page }) => {
  await page.goto("/profiles");
  await expect(page.getByRole("heading", { level: 1, name: "Profiles" })).toBeVisible();
  await expect(page.getByTestId("profile-card")).toHaveCount(13);

  const card = page.getByTestId("profile-card").filter({ hasText: "Offline Demo" });
  await card.getByRole("button", { name: "Start session" }).click();

  await expect(page).toHaveURL(/\/sessions\/s_/);
  await page.getByTestId("session-details-button").click();
  const details = page.getByTestId("session-details-sidebar");
  await expect(details).toBeVisible();
  await expect(details).toContainText("offline-demo");
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);

  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByTestId("transcript-item").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("reasoning-entry").first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Stop listening" }).click();
});

test("capture-only sessions expose transcripts without reasoning", async ({ page, request }) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { profile: "capture-only", title: "capture only e2e" },
  });
  const session = await created.json();

  await page.goto(`/sessions/${session.id}`);
  await expect(page.getByRole("heading", { name: "capture only e2e" })).toBeVisible();
  await expect(
    page.getByText("Reasoning is off for this profile"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Reason now" })).toBeDisabled();

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("creates a local profile and removes it again", async ({ page, request }) => {
  const id = `e2e-stack-${Date.now()}`;
  try {
    await page.goto("/profiles");
    await page.getByRole("button", { name: "New profile" }).click();

    const gridBox = await page.locator(".profile-grid").boundingBox();
    const sidebarBox = await page.locator(".profile-sidebar").boundingBox();
    expect(gridBox).not.toBeNull();
    expect(sidebarBox).not.toBeNull();
    // The sidebar is laid out beside the gallery and pushes it, not covers it.
    expect(sidebarBox!.x).toBeGreaterThanOrEqual(gridBox!.x + gridBox!.width);

    await page.getByLabel("Name", { exact: true }).fill("E2E Stack");
    await page.getByPlaceholder("interview-stack").fill(id);
    await page.getByLabel("Reasoning model").selectOption("gemma3:4b");
    await page.getByRole("button", { name: "Save profile" }).click();

    const card = page.getByTestId("profile-card").filter({ hasText: "E2E Stack" });
    await expect(card).toBeVisible();
    await expect(card.getByText("local", { exact: true })).toBeVisible();
    await expect(card.getByText(/RAM /)).toBeVisible();

    const body = await (await request.get(`${CORE}/api/profiles`)).json();
    const created = body.profiles.find((profile: { id: string }) => profile.id === id);
    expect(created.custom).toBe(true);
    expect(created.stack.llm_model).toBe("gemma3:4b");
  } finally {
    await request.delete(`${CORE}/api/profiles/${id}`);
  }
});

test("resource planner compares a stack with this machine", async ({ page }) => {
  await page.goto("/resources");
  await expect(page.getByRole("heading", { level: 1, name: "Resources" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "This machine", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Stack calculator" })).toBeVisible();

  await page.getByLabel("Start from a profile").selectOption("offline-demo");
  await expect(
    page.getByText(/Runs comfortably|Runs, with caveats|Not enough resources/),
  ).toBeVisible();

  await page.getByLabel("Start from a profile").selectOption("quality-review");
  await expect(page.getByText("Breakdown")).toBeVisible();
  await expect(page.getByText("Reasoning model").first()).toBeVisible();
});
