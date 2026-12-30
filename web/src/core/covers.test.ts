import { act, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { entry, snapshot, state } from "../test/messages";

vi.mock("./image", () => ({
  prepare: (file: Blob & { name: string }) =>
    Promise.resolve({
      url: `blob:${file.name}`,
      pixels: new Uint8ClampedArray(),
    }),
}));

class FakeObserver {
  static latest: FakeObserver | undefined;
  private observed = new Set<Element>();
  constructor(private callback: IntersectionObserverCallback) {
    FakeObserver.latest = this;
  }
  observe(element: Element) {
    this.observed.add(element);
  }
  unobserve(element: Element) {
    this.observed.delete(element);
  }
  see(uris: string[], isIntersecting: boolean) {
    const entries = [...this.observed]
      .filter((element) =>
        uris.includes(element.getAttribute("data-uri") ?? ""),
      )
      .map((target) => ({ target, isIntersecting }));
    this.callback(
      entries as unknown as IntersectionObserverEntry[],
      this as unknown as IntersectionObserver,
    );
  }
}

/** Answers every request after 100 ms; the ID of a cover is its address. */
function fakeServer() {
  const server = {
    /** The addresses of each request for IDs. */
    asked: [] as string[][],
    /** The IDs whose images were requested. */
    loaded: [] as string[],
    open: 0,
    mostOpen: 0,
    /** What the next answers leave out, and how many requests fail. */
    slow: new Set<string>(),
    failures: 0,
  };
  vi.stubGlobal("fetch", async (url: URL, init?: RequestInit) => {
    server.open += 1;
    server.mostOpen = Math.max(server.mostOpen, server.open);
    let answer: object;
    if (url.pathname.endsWith("/api/covers")) {
      const { uris } = JSON.parse(init?.body as string) as { uris: string[] };
      server.asked.push(uris);
      const known = uris.filter((uri) => !server.slow.has(uri));
      const covers = Object.fromEntries(known.map((uri) => [uri, uri]));
      answer = { ok: true, json: () => Promise.resolve({ covers }) };
    } else {
      const id = url.pathname.split("/api/cover/")[1] ?? "";
      server.loaded.push(id);
      answer = { ok: true, blob: () => Promise.resolve({ name: id }) };
    }
    const failed = server.failures > 0;
    if (failed) server.failures -= 1;
    await new Promise((resolve) => setTimeout(resolve, 100));
    server.open -= 1;
    if (failed) throw new TypeError("no connection");
    return answer;
  });
  return server;
}

async function load() {
  vi.resetModules();
  const covers = await import("./covers");
  const { applyMessage } = await import("./store");

  function Picture({ uri }: { uri: string }) {
    const { ref } = covers.useCover(uri);
    return createElement("span", { ref, "data-uri": uri });
  }
  const page = (uris: string[]) =>
    uris.map((uri) => createElement(Picture, { key: uri, uri }));
  const view = render(page([]));

  return {
    ...covers,
    applyMessage,
    /** These are on the page, and in sight. */
    show(uris: string[], all = uris) {
      view.rerender(page(all));
      act(() => {
        FakeObserver.latest?.see(uris, true);
      });
    },
    hide(uris: string[]) {
      act(() => {
        FakeObserver.latest?.see(uris, false);
      });
    },
    held: () => Object.keys(covers.covers.getState()),
  };
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const songs = (count: number, from = 0) =>
  Array.from({ length: count }, (_, n) => `fake:${String(from + n)}`);

let server: ReturnType<typeof fakeServer>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  server = fakeServer();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("Covers take one connection", async () => {
  const page = await load();

  page.show(songs(10), songs(30));
  await wait(20);
  page.show(songs(20, 10), songs(30)); // While the first request is open.
  await wait(10_000);

  expect(page.held()).toEqual(songs(30));
  expect(server.mostOpen).toBe(1);
  expect(server.asked.map((uris) => uris.length)).toEqual([10, 10, 10]);
});

test("The current song and the next one come first", async () => {
  const page = await load();
  const queue = [entry(100), entry(101), entry(102)];
  const playing = (tlid: number) =>
    snapshot({
      state: state({
        queue,
        playback: {
          state: "playing",
          current: queue.find((song) => song.tlid === tlid) ?? null,
          positionMs: 0,
          streamTitle: null,
        },
      }),
    });
  const stop = page.startCovers();

  page.show(songs(30));
  await wait(250); // The first ten are asked for, and one image is loaded.
  const before = server.loaded.length;
  act(() => {
    page.applyMessage(playing(101));
  });
  await wait(600);

  // After the image that was already under way.
  expect(server.loaded.slice(before, before + 2)).toEqual([
    "fake:101",
    "fake:102",
  ]);
  stop();
});

test("A cover that takes longer is asked for again", async () => {
  const page = await load();
  server.slow.add("fake:0");

  page.show(songs(2));
  await wait(1000);

  expect(page.held()).toEqual(["fake:1"]);
  expect(server.asked).toHaveLength(1);
  server.slow.clear();
  await wait(5000);
  expect(server.asked[1]).toEqual(["fake:0"]);
  expect(page.held()).toEqual(["fake:1", "fake:0"]);
});

test("A cover that takes longer is asked for again, after a lost connection", async () => {
  const page = await load();
  server.failures = 1;

  page.show(["fake:0"], songs(2));
  await wait(1000);
  page.show(["fake:1"], songs(2));
  await wait(1000);

  expect(page.held()).toEqual(["fake:1"]); // Meanwhile others are loaded.
  await wait(5000);
  expect(page.held()).toEqual(["fake:1", "fake:0"]);
});

test("A cover out of sight is not asked for again", async () => {
  const page = await load();
  server.slow.add("fake:0");

  page.show(["fake:0"]);
  await wait(1000);
  page.hide(["fake:0"]);
  await wait(20_000);

  expect(server.asked).toHaveLength(1);
});

test("An address that is too long holds back no others", async () => {
  const page = await load();
  const long = `fake:${"x".repeat(1996)}`;
  const uris = [long, "", "fake:1"];
  const stop = page.startCovers();
  act(() => {
    page.applyMessage(
      snapshot({
        state: state({
          playback: {
            state: "playing",
            current: entry(1, { uri: long }),
            positionMs: 0,
            streamTitle: null,
          },
        }),
      }),
    );
  });

  page.show(uris);
  await wait(1000);

  expect(server.asked).toEqual([["fake:1"]]);
  expect(page.held()).toEqual(["fake:1"]);
  stop();
});

test("Covers out of sight are forgotten", async () => {
  const page = await load();
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  page.show(songs(300));
  await wait(60_000);
  expect(page.held()).toHaveLength(300);
  page.hide(["fake:1", "fake:2"]);
  expect(revoke).not.toHaveBeenCalled();

  page.show(["fake:300"], songs(301));
  await wait(1000);

  expect(page.held()).toHaveLength(300);
  expect(page.held()).toContain("fake:0");
  expect(page.held()).not.toContain("fake:1");
  expect(page.held()).toContain("fake:2");
  expect(revoke.mock.calls).toEqual([["blob:fake:1"]]);
});

test("Covers out of sight are forgotten, but not that of the current song", async () => {
  const page = await load();
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const current = entry(1000);
  const stop = page.startCovers();
  act(() => {
    page.applyMessage(
      snapshot({
        state: state({
          queue: [current],
          playback: {
            state: "playing",
            current,
            positionMs: 0,
            streamTitle: null,
          },
        }),
      }),
    );
  });
  // Loaded first, so it is the oldest; no element shows it.
  await wait(1000);
  page.show(songs(299));
  await wait(60_000);
  expect(page.held()).toHaveLength(300);
  // A row is taken off the page, and no observer says that it left the screen.
  const left = songs(299).filter((uri) => uri !== "fake:1");
  page.show([], left);
  expect(revoke).not.toHaveBeenCalled();

  page.show(["fake:300"], [...left, "fake:300"]);
  await wait(1000);

  expect(page.held()).toContain(current.uri);
  expect(page.held()).not.toContain("fake:1");
  expect(revoke.mock.calls).toEqual([["blob:fake:1"]]);
  stop();
});
