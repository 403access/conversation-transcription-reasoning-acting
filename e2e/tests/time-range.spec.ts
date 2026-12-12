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
