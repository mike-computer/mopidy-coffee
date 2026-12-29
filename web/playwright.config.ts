import { defineConfig, devices } from "@playwright/test";

import { launchOptions } from "./chromium.ts";
import { devMopidyUrl } from "./dev-mopidy.ts";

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
