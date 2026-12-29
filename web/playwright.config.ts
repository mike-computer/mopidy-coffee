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
  use: { baseURL: `${devMopidyUrl}/coffee/`, launchOptions },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
});
