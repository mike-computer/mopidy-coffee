/** Stands in for `api/search` and `api/open`, and opens the search popup. */
import { expect, type Page } from "@playwright/test";

import type { TemplateId } from "../src/core/template.ts";
import { installPlayer } from "./player.ts";

type Request = {
  body: Record<string, unknown>;
  send: (text: string) => void;
  end: () => void;
  breakOff: () => void;
};

declare global {
  interface Window {
    searches?: Request[];
  }
}

/**
 * Replace `fetch` for the two streams, before the page is opened. Playwright's
 * `route.fulfill` can only send a whole answer at once.
 */
async function installSources(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const requests: Request[] = [];
    window.searches = requests;
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(input as URL, window.location.href);
      if (!/\/api\/(search|open)$/.test(url.pathname)) {
        return real(input, init);
      }
      let stream: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => {
          stream = controller;
        },
      });
      const asked = JSON.parse(init?.body as string) as Record<string, unknown>;
      // The one text that this server rejects.
      if (asked["text"] === "(") {
        return Promise.resolve(new Response("{}", { status: 400 }));
      }
      init?.signal?.addEventListener("abort", () => {
        stream.error(new DOMException("aborted", "AbortError"));
      });
      requests.push({
        body: asked,
        send: (text) => {
          stream.enqueue(new TextEncoder().encode(text));
        },
        end: () => {
          stream.close();
        },
        breakOff: () => {
          stream.error(new TypeError("network error"));
        },
      });
      return Promise.resolve(new Response(body));
    };
  });
  await page.route("**/api/queue/add", (route) =>
    route.fulfill({ status: 204 }),
  );
}

export async function openPage(
  page: Page,
  look: TemplateId,
  hash = "",
): Promise<void> {
  await page.addInitScript((id) => {
    localStorage.setItem("mopidy-coffee.template", id);
  }, look);
  await installPlayer(page);
  await installSources(page);
  await page.goto(`./${hash}`);
  await expect(page.locator('[data-slot="song"]')).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
}

export const popup = (page: Page) =>
  page.getByRole("dialog", { name: "Search" });
export const field = (page: Page) =>
  popup(page).getByRole("textbox", { name: "Song, artist, album or link" });
export const list = (page: Page) =>
  popup(page).getByRole("region", { name: "Results" });
export const opener = (page: Page) =>
  page.locator('[data-opens="search"]:visible');

export async function openPopup(page: Page): Promise<void> {
  await opener(page).click();
  await expect(popup(page)).toBeVisible();
}

export async function submit(page: Page, text: string): Promise<void> {
  await field(page).fill(text);
  await field(page).press("Enter");
}

/** Send a line to the request that was made last. */
export async function answer(page: Page, ...lines: unknown[]): Promise<void> {
  await page.waitForFunction(() => window.searches?.length);
  await page.evaluate(
    (text) => {
      window.searches?.at(-1)?.send(text);
    },
    lines.map((line) => `${JSON.stringify(line)}\n`).join(""),
  );
}

/** Wait until what was sent is drawn. */
export const drawn = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );

export const scrollTop = (page: Page) =>
  list(page).evaluate((element) => element.scrollTop);

/** Scroll the results as a finger or a wheel does. */
export async function scroll(
  page: Page,
  distance: number,
  touch: boolean,
): Promise<void> {
  const box = (await list(page).boundingBox())!;
  const x = box.x + 30;
  const from = box.y + box.height - 10;
  const before = await scrollTop(page);
  if (touch) {
    const client = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: y === undefined ? [] : [{ x, y }],
      });
    await send("touchStart", from);
    for (let step = 1; step <= 8; step++) {
      await send("touchMove", from - (distance * step) / 8);
    }
    await send("touchEnd");
    await client.detach();
  } else {
    await page.mouse.move(x, from);
    await page.mouse.wheel(0, distance);
  }
  await expect.poll(() => scrollTop(page)).not.toBe(before);
  // Until a fling has come to rest.
  let last = -1;
  await expect
    .poll(async () => {
      const now = await scrollTop(page);
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
}
