import { existsSync } from "node:fs";

import { defineConfig, devices } from "@playwright/test";

import { devMopidyUrl } from "./dev-mopidy.ts";

// Prefer the system browser, so nothing has to be downloaded.
const systemChromium = "/usr/bin/chromium";
const launchOptions = existsSync(systemChromium)
  ? { executablePath: systemChromium }
  : {};

export default defineConfig({
  testDir: "e2e",
  forbidOnly: Boolean(process.env.CI),
  // All tests share one Mopidy, and with it one queue.
  workers: 1,
  use: { baseURL: `${devMopidyUrl}/`, launchOptions },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
});
