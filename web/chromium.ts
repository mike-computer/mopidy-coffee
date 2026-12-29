import { existsSync } from "node:fs";

// Prefer the system browser, so nothing has to be downloaded.
const systemChromium = "/usr/bin/chromium";

export const launchOptions = existsSync(systemChromium)
  ? { executablePath: systemChromium }
  : {};
