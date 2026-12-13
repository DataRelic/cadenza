import { defineConfig } from "@playwright/test"

const baseURL = process.env.CADENZA_URL || "http://127.0.0.1:4179"
export default defineConfig({
  testDir: "./tests/browser",
  testIgnore: process.env.FULL_PLAYBACK === "1" ? [] : ["**/live.spec.ts"],
  timeout: 30000,
  retries: 0,
  workers: 2,
  use: { baseURL, viewport: { width: 1440, height: 900 }, trace: "retain-on-failure" },
  expect: {
    timeout: 10000,
    toHaveScreenshot: { maxDiffPixelRatio: 0.002, threshold: 0.12, animations: "disabled" },
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    {
      name: "firefox",
      use: { browserName: "firefox" },
      testMatch: ["**/player.spec.ts", "**/live.spec.ts"],
    },
    {
      name: "webkit",
      testMatch: ["**/player.spec.ts", "**/live.spec.ts"],
      use: { browserName: "webkit", launchOptions: { executablePath: process.env.WEBKIT_PATH } },
    },
  ],
  webServer: process.env.CADENZA_URL
    ? undefined
    : {
        command: "pnpm exec vite preview --host 127.0.0.1 --port 4179 --strictPort",
        url: baseURL,
        reuseExistingServer: false,
      },
})
