import { expect, test, type Page } from "@playwright/test";

const CORE = process.env.CTRA_E2E_CORE_URL ?? "http://127.0.0.1:8790";

async function instrumentAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const capture = { plays: 0, srcs: [] as string[] };
    (window as unknown as { __ctraAudio: typeof capture }).__ctraAudio = capture;
    HTMLMediaElement.prototype.play = function play() {
      capture.plays += 1;
      capture.srcs.push(this.src);
      // Hold the playing state so the assertion does not race the clip end.
      return Promise.resolve();
    };
  });
}

test("clicking transcript words plays the matching recording clip", async ({
  page,
  request,
}) => {
  await instrumentAudio(page);
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "word playback", settings: { auto_reason: false } },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto(`/sessions/${session.id}`);
  await page.getByRole("button", { name: "Start listening" }).click();

  const word = page.getByTestId("transcript-word").first();
  await expect(word).toBeVisible({ timeout: 25_000 });
  await page.getByRole("button", { name: "Stop listening" }).click();

  const firstClip = page.waitForRequest(
    (request) =>
      request.url().includes(`/api/sessions/${session.id}/audio/clip`) &&
      request.url().includes("start_ms="),
  );
  await word.click();
  const clipRequest = await firstClip;
  expect(clipRequest.url()).toContain("end_ms=");

  await expect(word).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(async () => {
      const capture = await page.evaluate(
        () => (window as unknown as { __ctraAudio?: { plays: number; srcs: string[] } }).__ctraAudio,
      );
      return capture?.srcs[0] ?? "";
    })
    .toMatch(/^blob:/);

  const second = page.getByTestId("transcript-word").nth(1);
  if ((await second.count()) > 0) {
    const secondClip = page.waitForRequest((request) =>
      request.url().includes(`/api/sessions/${session.id}/audio/clip`),
    );
    await second.focus();
    await second.press("Enter");
    await secondClip;
    await expect(second).toHaveAttribute("aria-pressed", "true");
  }

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});
