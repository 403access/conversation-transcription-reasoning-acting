import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const CORE = process.env.CTRA_E2E_CORE_URL ?? "http://127.0.0.1:8790";

type AudioCapture = { plays: number; srcs: string[] };

async function instrumentAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const capture = { plays: 0, srcs: [] as string[] };
    (window as unknown as { __ctraAudio: typeof capture }).__ctraAudio = capture;

    HTMLMediaElement.prototype.play = function play() {
      capture.plays += 1;
      capture.srcs.push(this.src);
      // Keep the element "playing" for the lifetime of the test so the UI can
      // assert its speaking state without depending on a real audio device.
      return Promise.resolve();
    };
  });
}

async function capture(page: Page): Promise<AudioCapture> {
  return page.evaluate(
    () =>
      (window as unknown as { __ctraAudio: AudioCapture }).__ctraAudio ?? {
        plays: 0,
        srcs: [],
      },
  );
}

async function createSession(
  request: APIRequestContext,
  title: string,
  settings: Record<string, unknown>,
) {
  const response = await request.post(`${CORE}/api/sessions`, {
    data: { title, settings },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string };
}

test("auto voice reads the reasoning reply with a local WAV", async ({ page, request }) => {
  await instrumentAudio(page);
  const session = await createSession(request, "voice auto", {
    asr_language: "en",
    auto_reason: true,
    speak_replies: true,
  });

  await page.goto(`/sessions/${session.id}`);
  await expect(page.getByTestId("voice-toggle")).toContainText("Voice on");

  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByTestId("reasoning-entry").first()).toBeVisible({ timeout: 25_000 });

  const indicator = page.getByTestId("speech-indicator");
  await expect(indicator).toBeVisible({ timeout: 25_000 });
  await expect(indicator).toHaveAttribute("data-status", "playing");
  await expect(indicator).toHaveAttribute("data-engine", "mock");
  await expect(indicator).toHaveAttribute("data-language", "en");

  const spoken = await indicator.getAttribute("data-text");
  expect((spoken ?? "").length).toBeGreaterThan(30);
  expect(spoken).toContain("conversation is still local");

  await expect.poll(async () => (await capture(page)).plays).toBeGreaterThan(0);
  const audio = await capture(page);
  expect(audio.srcs[0]).toMatch(/^data:audio\/wav;base64,/);

  await page.getByRole("button", { name: "Stop listening" }).click();
  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("manual replay speaks a finished reasoning entry", async ({ page, request }) => {
  await instrumentAudio(page);
  const session = await createSession(request, "voice replay", {
    asr_language: "en",
    auto_reason: true,
    speak_replies: false,
  });

  await page.goto(`/sessions/${session.id}`);
  await expect(page.getByTestId("voice-toggle")).toContainText("Voice off");

  await page.getByRole("button", { name: "Start listening" }).click();
  const entry = page.getByTestId("reasoning-entry").first();
  await expect(entry).toBeVisible({ timeout: 25_000 });
  await expect(entry.getByTestId("speak-reasoning")).toBeEnabled({ timeout: 15_000 });
  await page.getByRole("button", { name: "Stop listening" }).click();

  expect((await capture(page)).plays).toBe(0);
  await entry.getByTestId("speak-reasoning").click();

  const indicator = page.getByTestId("speech-indicator");
  await expect(indicator).toBeVisible({ timeout: 15_000 });
  await expect(indicator).toHaveAttribute("data-status", "playing");
  const spoken = await indicator.getAttribute("data-text");
  expect((spoken ?? "").length).toBeGreaterThan(30);

  await expect.poll(async () => (await capture(page)).plays).toBeGreaterThan(0);
  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("stop speaking and the voice toggle are independent and persistent", async ({
  page,
  request,
}) => {
  await instrumentAudio(page);
  const session = await createSession(request, "voice mute", {
    asr_language: "en",
    auto_reason: true,
    speak_replies: true,
  });

  await page.goto(`/sessions/${session.id}`);
  await page.getByRole("button", { name: "Start listening" }).click();

  const indicator = page.getByTestId("speech-indicator");
  await expect(indicator).toBeVisible({ timeout: 25_000 });
  await expect(indicator).toHaveAttribute("data-status", "playing");

  await page.getByTestId("stop-speech").click();
  await expect(indicator).toBeHidden();

  await page.getByTestId("voice-toggle").click();
  await expect(page.getByTestId("voice-toggle")).toContainText("Voice off");

  await expect
    .poll(async () => {
      const detail = await request.get(`${CORE}/api/sessions/${session.id}`);
      const body = await detail.json();
      return body.session.settings.speak_replies;
    })
    .toBe(false);

  await page.getByRole("button", { name: "Stop listening" }).click();
  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("German sessions get German voice output", async ({ page, request }) => {
  await instrumentAudio(page);
  await page.addInitScript(() => window.localStorage.setItem("ctra.lang", "de"));
  const session = await createSession(request, "Deutsch vorlesen", {
    asr_language: "de",
    auto_reason: true,
    speak_replies: true,
  });

  await page.goto(`/sessions/${session.id}`);
  await expect(page.getByTestId("voice-toggle")).toContainText("Stimme an");

  await page.getByRole("button", { name: "Zuhören starten" }).click();
  await expect(page.getByTestId("reasoning-entry").first()).toBeVisible({ timeout: 25_000 });

  const indicator = page.getByTestId("speech-indicator");
  await expect(indicator).toBeVisible({ timeout: 25_000 });
  await expect(indicator).toHaveAttribute("data-status", "playing");
  await expect(indicator).toHaveAttribute("data-language", "de");

  const spoken = await indicator.getAttribute("data-text");
  expect(spoken).toContain("Unterhaltung bleibt lokal");

  await expect.poll(async () => (await capture(page)).plays).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Zuhören stoppen" }).click();
  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("voice settings round-trip through the settings panel", async ({ page, request }) => {
  const session = await createSession(request, "voice settings", {
    asr_language: "en",
    speak_replies: false,
  });

  await page.goto(`/sessions/${session.id}`);
  await page.getByRole("button", { name: "Settings" }).click();

  await page.getByLabel("Speak reasoning replies automatically").check();
  await page.getByLabel("Voice", { exact: true }).selectOption("mock");
  await page.getByRole("button", { name: "Apply" }).click();

  await expect
    .poll(async () => {
      const detail = await request.get(`${CORE}/api/sessions/${session.id}`);
      const body = await detail.json();
      return {
        speak: body.session.settings.speak_replies,
        voice: body.session.settings.tts_voice,
      };
    })
    .toEqual({ speak: true, voice: "mock" });

  await expect(page.getByTestId("voice-toggle")).toContainText("Voice on");
  await request.delete(`${CORE}/api/sessions/${session.id}`);
});

test("speech events fan out to a second viewer tab", async ({ page, context, request }) => {
  await instrumentAudio(page);
  const viewer = await context.newPage();
  await instrumentAudio(viewer);

  const session = await createSession(request, "voice viewers", {
    asr_language: "en",
    auto_reason: true,
    speak_replies: true,
  });

  await page.goto(`/sessions/${session.id}`);
  await viewer.goto(`/sessions/${session.id}`);

  await page.getByRole("button", { name: "Start listening" }).click();

  for (const target of [page, viewer]) {
    const indicator = target.getByTestId("speech-indicator");
    await expect(indicator).toBeVisible({ timeout: 25_000 });
    await expect(indicator).toHaveAttribute("data-status", "playing");
  }

  await expect
    .poll(async () => (await capture(viewer)).plays)
    .toBeGreaterThan(0);

  await page.getByRole("button", { name: "Stop listening" }).click();
  await viewer.close();
  await request.delete(`${CORE}/api/sessions/${session.id}`);
});
