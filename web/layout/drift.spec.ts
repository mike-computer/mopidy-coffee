/** Pour's drifting ink, in a real browser with WebGL. */
import { expect, type Page, test } from "@playwright/test";

import { entry, snapshot, state } from "../src/test/messages.ts";
import { launchOptions } from "../chromium.ts";
import { installPlayer, push } from "./player.ts";

test.use({
  reducedMotion: "no-preference",
  launchOptions: {
    ...launchOptions,
    // Debian's Chromium has no WebGL without them; Playwright's own has.
    args: launchOptions.executablePath
      ? ["--use-angle=gl-egl", "--ignore-gpu-blocklist"]
      : [],
  },
});

// On the desktop only: the ink is the same on every screen.
test.skip(({ viewport }) => viewport!.width !== 1280);

declare global {
  interface Window {
    /** How often the ink has been drawn. */
    draws?: number;
    pageHidden?: boolean;
  }
}

const canvas = (page: Page) => page.locator(".pour-pool canvas");

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("mopidy-coffee.template", "pour");
    window.draws = 0;
    window.pageHidden = false;
    Object.defineProperty(document, "hidden", {
      get: () => window.pageHidden,
    });
    const prototype = WebGLRenderingContext.prototype;
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const draw = prototype.drawElements;
    prototype.drawElements = function (...args) {
      window.draws! += 1;
      draw.apply(this, args);
    };
  });
  await installPlayer(page);
  await page.goto("./");
  await expect(page.locator('[data-slot="song"]')).toBeAttached();
  return errors;
}

const send = (
  page: Page,
  playback: "playing" | "paused" | "stopped",
  album = "Kitchen Radio",
) =>
  push(
    page,
    snapshot({
      state: state({
        playback: {
          state: playback,
          current: entry(1, { album }),
          positionMs: 0,
          streamTitle: null,
        },
        queue: [entry(1, { album })],
      }),
    }),
  );

const draws = (page: Page) => page.evaluate(() => window.draws!);

/** How many pictures are drawn within this time. */
async function drawnWithin(page: Page, ms: number): Promise<number> {
  const before = await draws(page);
  // Nothing to wait for: what counts is what happens in this time.
  await page.waitForTimeout(ms);
  return (await draws(page)) - before;
}

async function drifting(page: Page): Promise<void> {
  const before = await draws(page);
  // As in the covers tests: a busy machine takes longer.
  const loaded = { timeout: 15_000 };
  await expect.poll(() => draws(page), loaded).toBeGreaterThan(before + 3);
  await expect(canvas(page)).toBeVisible(loaded);
}

/** A part of the background that no control covers. */
const freeInk = (page: Page) =>
  page.screenshot({ clip: { x: 300, y: 100, width: 400, height: 300 } });

/** The mean difference of two screenshots, in levels of 255. */
function difference(page: Page, a: Buffer, b: Buffer): Promise<number> {
  return page.evaluate(
    async (pictures) => {
      const [first, second] = await Promise.all(
        pictures.map(async (data) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const surface = document.createElement("canvas");
          surface.width = image.width;
          surface.height = image.height;
          const context = surface.getContext("2d")!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height).data;
        }),
      );
      const sum = first!.reduce(
        (total, value, index) => total + Math.abs(value - second![index]!),
        0,
      );
      return sum / first!.length;
    },
    [a.toString("base64"), b.toString("base64")],
  );
}

test("The ink drifts only while music plays", async ({ page }) => {
  const errors = await open(page);
  await send(page, "paused");
  await page.evaluate(() => document.fonts.ready);
  expect(await drawnWithin(page, 500)).toBe(0);
  // The pool fades in, and would still do so in the screenshot.
  await page
    .locator(".pour-pool")
    .evaluate((pool) =>
      Promise.all(pool.getAnimations().map((a) => a.finished)),
    );
  const still = await freeInk(page);

  await send(page, "playing");
  await expect(canvas(page)).toBeVisible();
  // At first nothing is bent, so the canvas replaces the picture without a jump.
  expect(await difference(page, still, await freeInk(page))).toBeLessThan(4);
  await drifting(page);
  const rate = await drawnWithin(page, 1000);
  expect(rate).toBeGreaterThan(5);
  expect(rate).toBeLessThanOrEqual(16);
  await page.waitForTimeout(2000);
  expect(await difference(page, still, await freeInk(page))).toBeGreaterThan(4);

  await send(page, "paused");
  await page.waitForTimeout(5000);
  expect(await drawnWithin(page, 1000)).toBe(0);
  await expect(canvas(page)).toBeVisible();

  // A new size empties the canvas, so it is drawn again, once.
  const before = await draws(page);
  await page.setViewportSize({ width: 1280, height: 700 });
  await expect.poll(() => draws(page)).toBeGreaterThan(before);
  expect(await drawnWithin(page, 500)).toBe(0);

  await send(page, "playing");
  await drifting(page);
  // Another album: a new picture, which drifts too.
  const old = await canvas(page).evaluateHandle((element: HTMLCanvasElement) =>
    element.getContext("webgl")!,
  );
  await send(page, "playing", "Low Season");
  await drifting(page);
  // Browsers keep only a few contexts.
  expect(await old.evaluate((context) => context.isContextLost())).toBe(true);
  expect(errors).toEqual([]);
});

test("The edges of the drifting ink are smooth", async ({ page }) => {
  await open(page);
  await send(page, "playing");
  await drifting(page);

  // The canvas is smaller than the picture, so several texels make one pixel.
  const smoothed = await canvas(page).evaluate((element: HTMLCanvasElement) => {
    const gl = element.getContext("webgl")!;
    const filter: unknown = gl.getTexParameter(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
    );
    return filter === gl.LINEAR_MIPMAP_LINEAR;
  });

  expect(smoothed).toBe(true);
});

test("The ink rests on a hidden page", async ({ page }) => {
  await open(page);
  await send(page, "playing");
  await drifting(page);
  const hide = (hidden: boolean) =>
    page.evaluate((value) => {
      window.pageHidden = value;
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);

  await hide(true);
  await page.waitForTimeout(200); // A step that was already planned.
  expect(await drawnWithin(page, 1000)).toBe(0);

  await hide(false);
  await drifting(page);
});

test("Reduced motion keeps the ink still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await send(page, "playing");
  expect(await drawnWithin(page, 1000)).toBe(0);
  await expect(canvas(page)).toBeHidden();

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await drifting(page);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(canvas(page)).toBeHidden();
  expect(await drawnWithin(page, 1000)).toBe(0);
  await expect(canvas(page)).toBeHidden();
});

// The browser may let a planned step read the setting before it announces the
// change, and then it never does.
test("Reduced motion hides the ink also when the change is not announced", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const prototype = MediaQueryList.prototype;
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const listen = prototype.addEventListener;
    prototype.addEventListener = function (
      this: MediaQueryList,
      ...args: Parameters<typeof listen>
    ) {
      if (args[0] !== "change") listen.apply(this, args);
    };
  });
  await open(page);
  await send(page, "playing");
  await drifting(page);

  await page.emulateMedia({ reducedMotion: "reduce" });

  await expect(canvas(page)).toBeHidden();
  expect(await drawnWithin(page, 1000)).toBe(0);
});

test("Without WebGL the ink is still", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  const errors = await open(page);

  await send(page, "playing");

  expect(await drawnWithin(page, 1000)).toBe(0);
  await expect(canvas(page)).toBeHidden();
  await expect(page.locator(".pour-pool")).toHaveCSS(
    "background-image",
    /blob:/,
  );
  await page.getByRole("button", { name: "Change look" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(errors).toEqual([]);
});

test("Without WebGL the ink is still, also when it is taken away", async ({
  page,
}) => {
  const errors = await open(page);
  await send(page, "playing");
  await drifting(page);
  await send(page, "paused");
  await page.waitForTimeout(5000);
  await expect(canvas(page)).toBeVisible();

  // At rest, so that only the browser's event can tell.
  await canvas(page).evaluate((element: HTMLCanvasElement) => {
    const context = element.getContext("webgl")!;
    context.getExtension("WEBGL_lose_context")!.loseContext();
  });

  await expect(canvas(page)).toBeHidden();
  expect(await drawnWithin(page, 1000)).toBe(0);
  await expect(canvas(page)).toBeHidden();
  expect(errors).toEqual([]);
});
