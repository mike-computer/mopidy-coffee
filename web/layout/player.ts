/** Stands in for Mopidy: the page gets its state from the test. */
import { expect, type Page } from "@playwright/test";

type Source = {
  closed: boolean;
  onmessage: ((event: MessageEvent<string>) => void) | null;
  onerror: (() => void) | null;
};

declare global {
  interface Window {
    sources?: Source[];
  }
}

/** Replace `EventSource`, before the page is opened. */
export async function installPlayer(page: Page): Promise<void> {
  // So that nothing asks the preview server. A route added later goes first.
  await page.route("**/api/covers", (route) =>
    route.fulfill({ json: { covers: {} } }),
  );
  await page.addInitScript(() => {
    const sources: Source[] = [];
    window.sources = sources;
    class FakeEventSource implements Source {
      closed = false;
      // The app sets these as properties, so `dispatchEvent` would not reach it.
      onmessage: Source["onmessage"] = null;
      onerror: Source["onerror"] = null;
      constructor() {
        sources.push(this);
      }
      close() {
        this.closed = true;
      }
    }
    Object.assign(window, { EventSource: FakeEventSource });
  });
}

/** Send a message, such as a snapshot, over the page's push connection. */
export async function push(page: Page, message: unknown): Promise<void> {
  await page.waitForFunction(() => window.sources?.at(-1)?.closed === false);
  await page.evaluate((data) => {
    window.sources?.at(-1)?.onmessage?.(new MessageEvent("message", { data }));
  }, JSON.stringify(message));
}

/** Unfold a long queue, for as long as the page is open. */
export async function showAll(page: Page): Promise<void> {
  // Playwright would scroll to the button. As by a pointer: with the keys, the
  // focus goes on to the first song that was hidden, and the list with it.
  await page.getByRole("button", { name: /^Show all / }).evaluateAll((all) => {
    for (const button of all) {
      button.dispatchEvent(
        new MouseEvent("click", { bubbles: true, detail: 1 }),
      );
    }
  });
  await expect(page.getByRole("button", { name: /^Show all / })).toHaveCount(0);
}
