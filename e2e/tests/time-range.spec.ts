import { expect, test } from "@playwright/test";

const CORE = process.env.CTRA_E2E_CORE_URL ?? "http://127.0.0.1:8790";

test("time range trims the transcript and resets", async ({ page, request }) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "time range e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto(`/sessions/${session.id}`);

  await expect(page.getByTestId("time-range")).toBeVisible();
  const start = page.getByTestId("time-range-start");
  const end = page.getByTestId("time-range-end");
  await expect(start).toHaveAttribute("aria-valuenow", "0");
  await expect(end).toHaveAttribute("aria-valuenow", "60000");

  const reset = page.getByRole("button", { name: "Full session" });
  await expect(reset).toBeDisabled();

  await start.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(start).toHaveAttribute("aria-valuenow", "2500");

  await end.focus();
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(end).toHaveAttribute("aria-valuenow", "57500");

  await expect(page.getByTestId("transcript-range-badge")).toContainText("0:02–0:57");
  await expect(page.getByTestId("transcript-range-empty")).toBeVisible();
  await expect(reset).toBeEnabled();

  await reset.click();
  await expect(start).toHaveAttribute("aria-valuenow", "0");
  await expect(end).toHaveAttribute("aria-valuenow", "60000");
  await expect(page.getByTestId("transcript-range-badge")).toHaveCount(0);

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("live tab switches to horizontally stacked layout and back", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "live layout e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto(`/sessions/${session.id}`);

  await expect(page.locator(".session-grid")).toBeVisible();
  await expect(page.getByTestId("live-layout-stacked")).toHaveCount(0);

  await page.getByRole("button", { name: "Live layout" }).click();
  await page
    .getByRole("option", { name: /All areas horizontally stacked/ })
    .click();
  const stacked = page.getByTestId("live-layout-stacked");
  await expect(stacked).toBeVisible();
  const panels = stacked.locator(":scope > *");
  await expect(panels).toHaveCount(7);
  await expect(page.locator(".session-grid")).toHaveCount(0);
  await expect(page.getByTestId("live-waveform")).toHaveAttribute(
    "data-orientation",
    "vertical",
  );
  await expect(page.getByTestId("conversation-map")).toHaveAttribute(
    "data-orientation",
    "vertical",
  );

  const stackedBox = await stacked.boundingBox();
  const first = await panels.nth(0).boundingBox();
  const second = await panels.nth(1).boundingBox();
  expect(stackedBox).not.toBeNull();
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  if (stackedBox && first && second) {
    expect(second.x).toBeGreaterThan(first.x);
    expect(Math.abs(second.y - first.y)).toBeLessThan(4);
    expect(first.height).toBeGreaterThan(stackedBox.height - 12);
    expect(Math.abs(second.height - first.height)).toBeLessThan(2);
  }

  await page.getByRole("button", { name: "Live layout" }).click();
  await page.getByRole("option", { name: /Default layout/ }).click();
  await expect(page.getByTestId("live-layout-stacked")).toHaveCount(0);
  await expect(page.locator(".session-grid")).toBeVisible();

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("live area dropdown toggles visible panels and persists", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "live areas e2e" },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto(`/sessions/${session.id}`);

  await page.getByRole("button", { name: "Visible areas" }).click();
  const areaMenu = page.locator(".multi-dropdown-menu");
  await expect(areaMenu).toHaveClass(/is-mega/);
  await expect(areaMenu.locator(".multi-option-preview")).toHaveCount(7);
  await expect(areaMenu.locator(".area-preview")).toHaveCount(7);
  const wideColumns = await areaMenu
    .locator(".dropdown-options")
    .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  expect(wideColumns).toBeGreaterThan(1);
  await expect(page.getByRole("option")).toHaveCount(7);
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 700, height: 800 });
  await page.getByRole("button", { name: "Visible areas" }).click();
  const narrowMenu = page.locator(".multi-dropdown-menu");
  await expect(narrowMenu).not.toHaveClass(/is-mega/);
  const narrowColumns = await narrowMenu
    .locator(".dropdown-options")
    .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  expect(narrowColumns).toBe(1);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.getByRole("button", { name: "Visible areas" }).click();
  await page
    .getByRole("option", { name: /Conversation map/ })
    .click();
  await expect(
    page.getByRole("option", { name: /Conversation map/ }),
  ).toHaveAttribute("aria-selected", "false");
  await page.keyboard.press("Escape");
  await expect(page.locator(".conversation-panel")).toHaveCount(0);
  await expect(page.locator(".meter-panel")).toBeVisible();
  await expect(page.getByRole("button", { name: "Visible areas" })).toContainText(
    "6 of 7 shown",
  );

  await page.getByRole("button", { name: "Live layout" }).click();
  await page
    .getByRole("option", { name: /All areas horizontally stacked/ })
    .click();
  await expect(page.getByTestId("live-layout-stacked").locator(":scope > *")).toHaveCount(6);

  await page.getByRole("button", { name: "Visible areas" }).click();
  await page.getByRole("button", { name: "Show all areas" }).click();
  await expect(page.getByRole("option")).toHaveCount(7);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("live-layout-stacked").locator(":scope > *")).toHaveCount(7);

  await page.reload();
  await expect(page.getByTestId("live-layout-stacked").locator(":scope > *")).toHaveCount(7);

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});
