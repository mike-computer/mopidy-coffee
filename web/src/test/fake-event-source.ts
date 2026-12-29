import { vi } from "vitest";

/** jsdom has no EventSource. This one does only what a test tells it to. */
export class FakeEventSource {
  /** Every connection since `install`, oldest first. */
  static instances: FakeEventSource[] = [];

  static install(): void {
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
  }

  static get latest(): FakeEventSource {
    const latest = FakeEventSource.instances.at(-1);
    if (!latest) throw new Error("no connection was opened");
    return latest;
  }

  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  readonly url: string;

  constructor(url: string | URL) {
    this.url = String(url);
    FakeEventSource.instances.push(this);
  }

  close(): void {
    this.closed = true;
  }

  send(message: unknown): void {
    this.sendText(JSON.stringify(message));
  }

  sendText(data: string): void {
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  fail(): void {
    this.onerror?.();
  }
}
