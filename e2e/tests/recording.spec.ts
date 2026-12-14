import { expect, test } from "@playwright/test";

const CORE = process.env.CTRA_E2E_CORE_URL ?? "http://127.0.0.1:8790";

test("replays the recording and benchmarks it with different models", async ({
  page,
  request,
}) => {
  const created = await request.post(`${CORE}/api/sessions`, {
    data: { title: "recording e2e", settings: { auto_reason: false } },
  });
  expect(created.status()).toBe(201);
  const session = await created.json();

  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "en"));
  await page.goto(`/sessions/${session.id}`);

  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByTestId("transcript-item").first()).toBeVisible({
    timeout: 25_000,
  });
  const liveWaveform = page.getByTestId("live-waveform");
  await expect(liveWaveform).toBeVisible();
  await expect(liveWaveform).toHaveAttribute("data-peaks", /^[1-9][0-9]*$/, {
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Stop listening" }).click();

  await page.getByRole("tab", { name: "Recording" }).click();
  const player = page.getByTestId("recording-player");
  await expect(player).toBeVisible();
  await expect(player).toHaveAttribute(
    "src",
    new RegExp(`/api/sessions/${session.id}/audio`),
  );

  const waveform = page.getByTestId("recording-waveform");
  await expect(waveform).toBeVisible();
  await expect(waveform).toHaveAttribute("data-peaks", /^[1-9][0-9]*$/, {
    timeout: 15_000,
  });
  await player.evaluate((element) => {
    const audio = element as HTMLAudioElement;
    return audio.readyState >= 1
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          audio.addEventListener("loadedmetadata", () => resolve(), { once: true });
        });
  });
  const box = await waveform.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  }
  await expect
    .poll(() => player.evaluate((element) => (element as HTMLAudioElement).currentTime))
    .toBeGreaterThan(0);

  await expect(page.getByRole("link", { name: "Download WAV" })).toHaveAttribute(
    "href",
    /download=true/,
  );

  await page.getByRole("button", { name: "Run benchmark" }).click();
  await expect(page.getByTestId("benchmark-result")).toHaveCount(2, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("benchmark-result").first()).toContainText("base");
  await expect(page.getByText("Previous runs")).toBeVisible();

  await request.delete(`${CORE}/api/sessions/${session.id}`);
});
