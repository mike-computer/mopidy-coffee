import { existsSync } from "node:fs";

// Prefer the system browser, so nothing has to be downloaded. CI downloads the
// version that belongs to Playwright, and must not pick up another.
const systemChromium = "/usr/bin/chromium";

export const launchOptions =
  !process.env.CI && existsSync(systemChromium)
    ? { executablePath: systemChromium }
    : {};
