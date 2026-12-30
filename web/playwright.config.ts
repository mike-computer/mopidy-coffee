import { defineConfig, devices } from "@playwright/test";

import { launchOptions } from "./chromium.ts";
import { devMopidyUrl } from "./dev-mopidy.ts";

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/only-e2e-mopidy.ts",
  forbidOnly: Boolean(process.env.CI),
  // All tests share one Mopidy, and with it one queue.
  workers: 1,
  // Some journeys wait for a slow source or a restart several times.
  timeout: 60_000,
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }]]
    : [["list"]],
  use: {
    baseURL: `${devMopidyUrl}/`,
    actionTimeout: 10_000,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"], launchOptions } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], launchOptions } },
    // WebKit, for Safari.
    { name: "iphone", use: { ...devices["iPhone 15"] } },
  ],
});
