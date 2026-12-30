/** Stands in for Mopidy: the page gets its state from the test. */
import type { Page } from "@playwright/test";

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
