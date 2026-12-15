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
  await expect(page.getByTestId("transcript-detail-sidebar")).toHaveCount(0);
  const liveWaveform = page.getByTestId("live-waveform");
  await expect(liveWaveform).toHaveAttribute("data-clip-start", /^\d+$/);
  await expect(liveWaveform).toHaveAttribute("data-clip-end", /^\d+$/);
  const clipStart = Number(await liveWaveform.getAttribute("data-clip-start"));
  const clipEnd = Number(await liveWaveform.getAttribute("data-clip-end"));
  expect(clipEnd).toBeGreaterThan(clipStart);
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

test("each transcript row has a play button and waveform for its audio slice", async ({
  page,
  request,
}) => {
  await instrumentAudio(page);
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "row playback", settings: { auto_reason: false } },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto(`/sessions/${session.id}`);
  await page.getByRole("button", { name: "Start listening" }).click();

  const playButton = page.getByTestId("transcript-play").first();
  await expect(playButton).toBeVisible({ timeout: 25_000 });
  const waveform = page.getByTestId("transcript-waveform").first();
  await expect(waveform).toBeVisible();
  await expect
    .poll(async () => waveform.getAttribute("data-peaks"))
    .not.toBe("0");
  await expect(waveform.locator("canvas")).toBeVisible();
  await page.getByRole("button", { name: "Stop listening" }).click();

  const rows = page.getByTestId("transcript-item");
  const rowCount = await rows.count();
  expect(rowCount).toBeGreaterThan(0);
  await expect(page.getByTestId("transcript-play")).toHaveCount(rowCount);
  await expect(page.getByTestId("transcript-waveform")).toHaveCount(rowCount);

  const rowClip = page.waitForRequest(
    (request) =>
      request.url().includes(`/api/sessions/${session.id}/audio/clip`) &&
      request.url().includes("start_ms=") &&
      request.url().includes("end_ms="),
  );
  await playButton.click();
  const clipRequest = await rowClip;
  expect(clipRequest.url()).toContain(`/api/sessions/${session.id}/audio/clip`);
  await expect(playButton).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(async () => {
      const capture = await page.evaluate(
        () => (window as unknown as { __ctraAudio?: { plays: number; srcs: string[] } }).__ctraAudio,
      );
      return capture?.srcs[0] ?? "";
    })
    .toMatch(/^blob:/);

  await playButton.click();
  await expect(playButton).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("transcript-detail-sidebar")).toHaveCount(0);

  await rows.first().locator(".transcript-time").click();
  expect(
    await page.locator(".transcript-body").evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.paddingLeft, style.paddingRight].join("|");
    }),
  ).toBe("0px|0px");
  expect(
    await page.locator(".transcript-line").first().evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.paddingRight, style.borderRadius].join("|");
    }),
  ).toBe("0px|0px");
  const detail = page.getByTestId("transcript-detail-sidebar");
  await expect(detail).toBeVisible();
  await expect(detail).toContainText("Transcript details");
  await expect(detail).toContainText("Word timings");
  await expect(detail).toContainText("Utterance ID");
  const detailTable = detail.locator("table.processing-detail-table");
  await expect(detailTable).toContainText("Audio duration");
  await expect(detailTable).toContainText("ASR latency");
  await expect(detailTable).toContainText("Realtime factor");
  await expect(detailTable).toContainText("Words");
  await expect(detailTable).toContainText("Language");
  await expect(detailTable.locator(".processing-detail-group")).toHaveCount(3);
  await expect(detailTable.locator(".processing-detail-group")).toContainText([
    "Audio",
    "Recognition",
    "Metadata",
  ]);
  const detailWaveform = detail.getByTestId("transcript-detail-waveform");
  await expect(detailWaveform).toBeVisible();
  await expect
    .poll(async () => detailWaveform.getAttribute("data-peaks"))
    .not.toBe("0");
  await expect(detail.locator("table.processing-detail-table")).toBeVisible();

  const detailPlay = detail.getByTestId("transcript-detail-play");
  const detailClip = page.waitForRequest(
    (request) =>
      request.url().includes(`/api/sessions/${session.id}/audio/clip`) &&
      request.url().includes("start_ms="),
  );
  await detailPlay.click();
  await detailClip;
  await expect(detailPlay).toHaveAttribute("aria-pressed", "true");
  await detailPlay.click();
  await expect(detailPlay).toHaveAttribute("aria-pressed", "false");

  const detailWord = detail.getByTestId("transcript-detail-word").first();
  const wordClip = page.waitForRequest((request) =>
    request.url().includes(`/api/sessions/${session.id}/audio/clip`),
  );
  await detailWord.click();
  await wordClip;
  await expect(detailWord).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});
