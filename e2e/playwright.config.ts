import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const coreUrl = process.env.CTRA_E2E_CORE_URL ?? "http://127.0.0.1:8790";
const dashboardUrl = process.env.CTRA_E2E_DASHBOARD_URL ?? "http://127.0.0.1:4175";

export default defineConfig({
  testDir: "./tests",
  timeout: 45_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: dashboardUrl,
    trace: "retain-on-failure",
    video: process.env.CI ? "retain-on-failure" : "off",
    launchOptions: {
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        `--use-file-for-fake-audio-capture=${path.join(here, "fixtures", "speech-loop.wav")}`,
        "--autoplay-policy=no-user-gesture-required",
      ],
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: `uv run uvicorn ctra.main:app --host 127.0.0.1 --port 8790`,
      cwd: path.join(root, "services", "core"),
      url: `${coreUrl}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        CTRA_ASR_ENGINE: "mock",
        CTRA_LLM_ENGINE: "mock",
        CTRA_TTS_ENGINE: "mock",
        CTRA_DATA_DIR: ".data-e2e",
        CTRA_AUTO_REASON: "true",
        CTRA_REASON_DEBOUNCE_MS: "400",
        CTRA_VAD_THRESHOLD: "0.005",
      },
    },
    {
      command:
        "npm run build --workspace @ctra/dashboard && " +
        "npm run preview --workspace @ctra/dashboard -- --port 4175 --strictPort",
      cwd: root,
      url: dashboardUrl,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: {
        CTRA_CORE_URL: coreUrl,
      },
    },
  ],
});
