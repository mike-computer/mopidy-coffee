/**
 * The layout checks: the built frontend in a real browser, without Mopidy.
 * Run them with `make layout`, which builds first.
 */
import { defineConfig } from "@playwright/test";

import { launchOptions } from "./chromium.ts";

const port = Number(process.env.LAYOUT_PORT ?? 6730);
const url = `http://127.0.0.1:${String(port)}/`;

// Not `isMobile`: the browser then widens its layout to fit content that is
// too wide, and hides the fault.
function screen(name: string, width: number, height: number, touch = true) {
  return { name, use: { viewport: { width, height }, hasTouch: touch } };
}

/** Runs only the checks that depend most on the exact size. */
const edge = (project: ReturnType<typeof screen>) => ({
  ...project,
  grep: /@edge/,
});

export default defineConfig({
  testDir: "layout",
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: true,
  use: { baseURL: url, launchOptions, reducedMotion: "reduce" },
  webServer: {
    command: `pnpm exec vite preview --host 127.0.0.1 --port ${String(port)} --strictPort`,
    url,
    reuseExistingServer: false,
  },
  projects: [
    screen("small", 320, 568),
    screen("phone", 360, 740),
    screen("landscape", 740, 360),
    screen("desktop", 1280, 800, false),
    edge(screen("wide-landscape", 915, 412)),
    edge(screen("narrow-landscape", 620, 360)),
    // A phone of 320 x 568 on its side.
    edge(screen("tiny-landscape", 568, 320)),
    edge(screen("tablet", 900, 700)),
    edge(screen("small-desktop", 1200, 800, false)),
  ],
});
