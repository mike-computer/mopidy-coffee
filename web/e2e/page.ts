/** The page as a person uses it, and the test that every journey starts from. */
import {
  test as base,
  type BrowserContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";

import { reset } from "./mopidy.ts";

export type Look = "Pour" | "Line";

type Fixtures = {
  /** What the pages logged as errors. A test fails when some are left. */
  errors: string[];
  /** Another person's device, with the page open in the given look. */
  another: (look?: Look) => Promise<Page>;
  /** With a finger where there is one, else with the mouse. */
  press: (target: Locator, at?: { x: number; y: number }) => Promise<void>;
};

function watch(page: Page, errors: string[]): void {
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    errors.push(`${message.text()} (${message.location().url})`);
  });
  page.on("pageerror", (error) => errors.push(error.message));
}

export const test = base.extend<Fixtures & { fresh: undefined }>({
  fresh: [
    async ({ baseURL }, use) => {
      await reset(new URL(baseURL!).origin);
      await use(undefined);
    },
    { auto: true },
  ],
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      watch(page, errors);
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
  another: async ({ browser, errors }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async (look = "Pour") => {
      const context = await browser.newContext();
      contexts.push(context);
      const page = await context.newPage();
      watch(page, errors);
      await open(page);
      if (look !== "Pour") await chooseLook(page, look);
      return page;
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
  press: async ({ hasTouch }, use) => {
    await use((target, position) => {
      const options = position ? { position } : {};
      return hasTouch ? target.tap(options) : target.click(options);
    });
  },
});

/** Open the page and wait until it knows the state of the player. */
export async function open(page: Page, url = "./"): Promise<void> {
  await page.goto(url);
  await expect(volume(page)).toBeEnabled();
}

export async function chooseLook(page: Page, look: Look): Promise<void> {
  await button(page, "Change look").click();
  await page.getByRole("button", { name: new RegExp(`^${look}`) }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-template",
    look.toLowerCase(),
  );
  await page
    .getByRole("dialog", { name: "Choose a look" })
    .getByRole("button", { name: "Close" })
    .click();
}

export const button = (scope: Page | Locator, name: string) =>
  scope.getByRole("button", { name, exact: true });

export const play = (page: Page) => button(page, "Play");
export const pause = (page: Page) => button(page, "Pause");
export const volume = (page: Page) =>
  page.getByRole("slider", { name: "Volume" });
export const position = (page: Page) =>
  page.getByRole("slider", { name: "Song position" });

/** The title of the current song, above the queue. */
export const playing = (page: Page, title: string) =>
  page.getByRole("heading", { level: 2, name: new RegExp(`^${title}`) });

/** A place on a slider, as a share of its width. */
export async function along(slider: Locator, share: number) {
  const box = (await slider.boundingBox())!;
  return { x: box.width * share, y: box.height / 2 };
}

export const queueRegion = (page: Page) =>
  page.getByRole("region", { name: "Queue", exact: true });

/** The songs of the queue, in the order in which they are shown. */
export const queued = (page: Page) =>
  queueRegion(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: /^Remove / }) });

/** Pour has its queue in a sheet on a small screen; elsewhere it is there. */
export async function openQueue(page: Page): Promise<void> {
  const link = page.getByRole("link", { name: /^Queue/ });
  // Line has a link of this name too, inside its queue, which does no harm.
  if (await link.isVisible()) await link.click();
  await expect(queueRegion(page)).toBeVisible();
}

export const popup = (page: Page) =>
  page.getByRole("dialog", { name: "Search" });

export async function openSearch(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^(Find a song|Search$)/ }).click();
  await expect(popup(page)).toBeVisible();
}

export async function search(page: Page, text: string): Promise<void> {
  await openSearch(page);
  const field = popup(page).getByRole("textbox", {
    name: "Song, artist, album or link",
  });
  await field.fill(text);
  await field.press("Enter");
}

export async function closeSearch(page: Page): Promise<void> {
  await button(popup(page), "Close search").click();
  await expect(popup(page)).toHaveCount(0);
}
