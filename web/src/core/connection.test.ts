import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { FakeEventSource } from "../test/fake-event-source";
import { entry, snapshot, state } from "../test/messages";
import { startConnection } from "./connection";
import { selectStatus, store } from "./store";

const reload = vi.fn();
let stop = () => {};

beforeEach(() => {
  vi.useFakeTimers();
  // The longest pauses, so that tests can tell when a retry is due.
  vi.spyOn(Math, "random").mockReturnValue(1);
  FakeEventSource.install();
  store.setState(store.getInitialState(), true);
  reload.mockClear();
});

afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
});

function start() {
  stop = startConnection({ reload });
}

function startLive() {
  start();
  FakeEventSource.latest.send(
    snapshot({ state: state({ queue: [entry(1)] }) }),
  );
  expect(status()).toBe("live");
}

const status = () => selectStatus(store.getState());
const connections = () => FakeEventSource.instances.length;
const seconds = (count: number) => vi.advanceTimersByTime(count * 1000);

function setVisibility(value: DocumentVisibilityState) {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(value);
  document.dispatchEvent(new Event("visibilitychange"));
}

test("API requests are resolved against the page address", () => {
  history.replaceState(null, "", "/music/party/?guest=1#/queue");

  start();

  expect(new URL(FakeEventSource.latest.url).pathname).toBe(
    "/music/party/api/events",
  );
});

// The page always has one connection status

test("the status follows the first connection", () => {
  start();
  expect(status()).toBe("connecting");

  FakeEventSource.latest.send(snapshot({ state: null }));
  expect(status()).toBe("waiting");

  FakeEventSource.latest.send(snapshot());
  expect(status()).toBe("live");
});

test("the status shows that Mopidy is busy", () => {
  startLive();

  FakeEventSource.latest.send({ type: "update", busy: true });
  expect(status()).toBe("busy");
  expect(store.getState().player?.queue).toHaveLength(1);

  FakeEventSource.latest.send({ type: "update", busy: false });
  expect(status()).toBe("live");
});

test("a lost connection keeps the last state", () => {
  startLive();

  FakeEventSource.latest.fail();
  seconds(1.9);
  expect(status()).toBe("live");
  seconds(0.1);

  expect(status()).toBe("reconnecting");
  expect(store.getState().player?.queue).toHaveLength(1);
});

test("a short interruption is not shown", () => {
  startLive();
  const seen = new Set<string>();
  const unsubscribe = store.subscribe(() => seen.add(status()));

  FakeEventSource.latest.fail();
  seconds(1);
  expect(connections()).toBe(2);
  FakeEventSource.latest.send(snapshot());
  seconds(10);
  unsubscribe();

  expect([...seen]).toEqual(["live"]);
});

test("a server that cannot be reached at first is shown as reconnecting", () => {
  // It accepted the connection, but sends nothing.
  start();
  seconds(2);
  expect(status()).toBe("reconnecting");
  expect(store.getState().player).toBeNull();
  stop();

  // It refuses every connection.
  store.setState(store.getInitialState(), true);
  start();
  FakeEventSource.latest.fail();
  seconds(1);
  FakeEventSource.latest.fail();
  seconds(1);
  expect(status()).toBe("reconnecting");
  expect(store.getState().player).toBeNull();
});

// The connection recovers by itself

function measurePause(): number {
  const before = connections();
  FakeEventSource.latest.fail();
  expect(FakeEventSource.latest.closed).toBe(true);
  let pause = 0;
  while (connections() === before) {
    seconds(1);
    pause += 1;
  }
  return pause;
}

test("repeated failures are retried ever more slowly", () => {
  startLive();
  expect([1, 2, 3, 4, 5, 6].map(measurePause)).toEqual([1, 2, 4, 8, 10, 10]);

  FakeEventSource.latest.send(snapshot());
  expect(measurePause()).toBe(1);
});

test("pages do not all come back at the same moment", () => {
  startLive();
  vi.mocked(Math.random).mockReturnValue(0);

  FakeEventSource.latest.fail();
  seconds(0.4);
  expect(connections()).toBe(1);
  seconds(0.1);
  expect(connections()).toBe(2);
});

test("an error response from a proxy is retried", () => {
  start();

  // The browser does not retry after a 502, so this is up to us.
  FakeEventSource.latest.fail();
  seconds(1);

  expect(connections()).toBe(2);
});

test("a silent connection is replaced", () => {
  startLive();
  const first = FakeEventSource.latest;
  seconds(30);
  first.send({ type: "ping" });
  seconds(34);
  expect(first.closed).toBe(false);

  seconds(1);
  expect(first.closed).toBe(true);
  seconds(1);
  expect(connections()).toBe(2);
});

test("a connection that never sends anything is replaced", () => {
  start();

  seconds(36);

  expect(FakeEventSource.instances[0]?.closed).toBe(true);
  expect(connections()).toBe(2);
});

test("coming back online reconnects immediately", () => {
  startLive();
  FakeEventSource.latest.fail();

  window.dispatchEvent(new Event("online"));

  expect(connections()).toBe(2);
  // Instead of the retry, not in addition to it.
  seconds(5);
  expect(connections()).toBe(2);
});

test("coming back online replaces a connection that still seems open", () => {
  startLive();
  const first = FakeEventSource.latest;

  window.dispatchEvent(new Event("online"));

  expect(first.closed).toBe(true);
  expect(connections()).toBe(2);
});

test("an unreadable message is treated as a lost connection", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  startLive();
  const before = store.getState().player;

  for (const [index, text] of ['{"type":"news"}', "not JSON"].entries()) {
    FakeEventSource.latest.sendText(text);

    expect(log).toHaveBeenCalledTimes(index + 1);
    expect(store.getState().player).toBe(before);
    expect(FakeEventSource.latest.closed).toBe(true);
    seconds(2);
    expect(connections()).toBe(index + 2);
  }
});

test("messages of a closed connection are ignored", () => {
  startLive();
  const first = FakeEventSource.latest;
  window.dispatchEvent(new Event("online"));

  first.send({ type: "update", busy: true });
  first.fail();
  seconds(1.5);

  expect(store.getState().busy).toBe(false);
  expect(connections()).toBe(2);
});

// Hidden pages hold no connection

test("a hidden page closes its connection", () => {
  startLive();

  setVisibility("hidden");
  expect(FakeEventSource.latest.closed).toBe(true);
  window.dispatchEvent(new Event("online"));
  seconds(3600);

  expect(connections()).toBe(1);
  expect(vi.getTimerCount()).toBe(0);
});

test("a hidden page does not retry a lost connection", () => {
  startLive();
  FakeEventSource.latest.fail();

  setVisibility("hidden");
  seconds(3600);

  expect(connections()).toBe(1);
});

test("a page hidden right after losing its connection stays live", () => {
  startLive();
  FakeEventSource.latest.fail();
  seconds(0.5);

  setVisibility("hidden");
  seconds(3600);

  expect(status()).toBe("live");
});

test("a page that is opened in the background waits until it is visible", () => {
  setVisibility("hidden");
  start();
  expect(connections()).toBe(0);

  setVisibility("visible");
  expect(connections()).toBe(1);
});

test("a page that becomes visible reconnects at once", () => {
  startLive();
  setVisibility("hidden");
  seconds(60);

  setVisibility("visible");
  expect(connections()).toBe(2);
  expect(store.getState().player?.queue).toHaveLength(1);

  // The browser reports a page from its cache twice.
  window.dispatchEvent(
    new PageTransitionEvent("pageshow", { persisted: true }),
  );
  expect(connections()).toBe(2);
});

test("a page restored from the browser's page cache reconnects at once", () => {
  startLive();
  FakeEventSource.latest.fail();

  window.dispatchEvent(
    new PageTransitionEvent("pageshow", { persisted: true }),
  );

  expect(connections()).toBe(2);
});

test("a page that becomes visible keeps its status at first", () => {
  startLive();
  setVisibility("hidden");
  seconds(60);
  expect(status()).toBe("live");

  setVisibility("visible");
  seconds(1.9);
  expect(status()).toBe("live");
  seconds(1.1);
  expect(status()).toBe("reconnecting");

  FakeEventSource.latest.send(snapshot());
  expect(status()).toBe("live");
});

// The page and the server run the same version

test("a page that is open during an upgrade reloads", () => {
  startLive();
  FakeEventSource.latest.fail();
  seconds(1);

  FakeEventSource.latest.send(snapshot({ version: "0.2.0" }));
  seconds(3600);

  expect(reload).toHaveBeenCalledTimes(1);
});

test("a page reloads when the new version's snapshot is unreadable", () => {
  startLive();
  FakeEventSource.latest.fail();
  seconds(1);

  FakeEventSource.latest.send({
    type: "snapshot",
    version: "0.2.0",
    state: "in another shape",
  });
  window.dispatchEvent(new Event("online"));
  seconds(3600);

  expect(reload).toHaveBeenCalledTimes(1);
  expect(connections()).toBe(2);
});

test("a reconnect to the same version does not reload", () => {
  startLive();
  FakeEventSource.latest.fail();
  seconds(1);

  FakeEventSource.latest.send(snapshot());

  expect(reload).not.toHaveBeenCalled();
  expect(status()).toBe("live");
});

test("An old page from a cache reloads once", () => {
  document.documentElement.dataset["version"] = "0.0.9";
  try {
    start();
    FakeEventSource.latest.send(snapshot());
    expect(reload).toHaveBeenCalledTimes(1);

    // The cache gives the same old page again: it stays as it is.
    start();
    FakeEventSource.latest.send(snapshot());
    expect(reload).toHaveBeenCalledTimes(1);
    expect(status()).toBe("live");
  } finally {
    delete document.documentElement.dataset["version"];
  }
});

test("A browser that blocks storage still connects", () => {
  vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
    throw new DOMException("blocked", "SecurityError");
  });

  startLive();
  FakeEventSource.latest.fail();
  seconds(1);
  FakeEventSource.latest.send(snapshot({ version: "0.2.0" }));

  // Without a note of it, a page from a cache would reload for ever.
  expect(reload).not.toHaveBeenCalled();
  expect(status()).toBe("live");
});
