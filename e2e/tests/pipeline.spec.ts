import { expect, test } from "@playwright/test";

const CORE = process.env.CTRA_CORE_URL ?? "http://127.0.0.1:8787";

test("health reports deterministic mock engines", async ({ request }) => {
  const response = await request.get(`${CORE}/api/health`);
  expect(response.ok()).toBeTruthy();
  const body = await response.json();
  expect(body.status).toBe("ok");
  expect(body.engines.asr.engine).toBe("mock");
  expect(body.engines.llm.engine).toBe("mock");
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
  await page.goto("/");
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

  await page.getByRole("button", { name: "Settings" }).click();
  const contextInput = page.getByLabel("Context utterances");
  await contextInput.fill("3");
  await page.getByRole("button", { name: "Apply" }).click();

  await expect
    .poll(async () => {
      const detail = await request.get(`${CORE}/api/sessions/${session.id}`);
      const body = await detail.json();
      return body.session.settings.context_utterances;
    })
    .toBe(3);

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});
