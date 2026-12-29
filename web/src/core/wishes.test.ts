/** The five rules of a wish, through the actions that make and drop one. */
import { renderHook } from "@testing-library/react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
  vi,
} from "vitest";

import type { State } from "../api/messages";
import { entry, snapshot, state } from "../test/messages";
import {
  dropPosition,
  dropVolume,
  setPosition,
  setVolume,
  useProgress,
  useVolume,
} from "./player";
import { applyMessage, store } from "./store";

/** Requests wait until the test answers them. */
let requests: {
  path: string;
  body: unknown;
  answer: (status: number) => void;
}[];

// One clock for all tests: a wish remembers when it last sent.
beforeAll(() => {
  vi.useFakeTimers();
});

afterAll(() => {
  vi.useRealTimers();
});

beforeEach(async () => {
  await vi.advanceTimersByTimeAsync(1_000);
  store.setState(store.getInitialState(), true);
  requests = [];
  vi.stubGlobal("fetch", (url: URL, init: RequestInit) => {
    return new Promise<Response>((resolve) => {
      requests.push({
        path: url.pathname.replace("/api/", ""),
        body: JSON.parse(init.body as string),
        answer: (status) => {
          resolve(new Response(null, { status }));
        },
      });
    });
  });
});

afterEach(async () => {
  // Nothing of one test may still be under way in the next.
  dropVolume();
  dropPosition();
  for (const request of requests) request.answer(204);
  await vi.runAllTimersAsync();
  vi.unstubAllGlobals();
});

const sent = () => requests.map(({ body }) => body);
const volume = () => store.getState().wishes.volume;
const position = () => store.getState().wishes.position;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

async function answer(status = 204) {
  requests.at(-1)?.answer(status);
  await pass(0);
}

function receive(
  playback: Partial<State["playback"]> = {},
  mixer: State["mixer"] = { volume: 40, mute: false },
) {
  applyMessage(
    snapshot({
      state: state({
        mixer,
        playback: {
          state: "paused",
          current: entry(1),
          positionMs: 20_000,
          streamTitle: null,
          ...playback,
        },
        queue: [entry(1), entry(2)],
      }),
    }),
  );
}

const drag = (value: number) => {
  setVolume(value, { held: true, send: true });
};
const release = (value: number) => {
  setVolume(value, { held: false, send: true });
};
const step = (ms: number) => {
  setPosition(ms, { held: false, send: true });
};

test("one request at a time, and only the newest value is sent next", async () => {
  receive();
  drag(41);
  drag(42);
  drag(43);
  await pass(500);
  expect(sent()).toEqual([{ volume: 41 }]);

  await answer();

  expect(sent()).toEqual([{ volume: 41 }, { volume: 43 }]);
});

test("requests start at least 100 ms apart", async () => {
  receive();
  drag(41);
  await answer();
  drag(42);
  await pass(99);
  expect(requests).toHaveLength(1);

  await pass(1);

  expect(sent()).toEqual([{ volume: 41 }, { volume: 42 }]);
});

test("a value that is only shown is not sent", async () => {
  receive();
  setVolume(70, { held: true, send: false });
  await pass(500);

  expect(requests).toHaveLength(0);
  expect(volume()).toEqual({ value: 70, held: true });
});

test("a wish goes when the server shows it, not while a request is under way", async () => {
  receive({}, { volume: 40, mute: false });
  release(40);
  expect(volume()).toEqual({ value: 40, held: false });

  await answer();

  expect(volume()).toBeNull();
});

test("a released wish waits for the server's update", async () => {
  receive();
  release(70);
  await answer();
  expect(volume()).not.toBeNull();

  receive({}, { volume: 70, mute: false });

  expect(volume()).toBeNull();
});

test("a muted server does not show a volume", async () => {
  receive();
  release(70);
  await answer();

  receive({}, { volume: 70, mute: true });

  expect(volume()).not.toBeNull();
});

test("a wish goes when its command fails", async () => {
  receive();
  release(70);

  await answer(502);

  expect(volume()).toBeNull();
});

test("a held wish stays when its command fails", async () => {
  receive();
  drag(70);

  await answer(502);
  await pass(5_000);

  expect(volume()).toEqual({ value: 70, held: true });
});

test("a value set after a wish was dropped while one waited is sent", async () => {
  receive();
  drag(41);
  await answer();
  // Within the 100 ms between two requests, so this one waits for its turn.
  drag(42);
  dropVolume();

  release(60);
  await pass(500);

  expect(sent()).toEqual([{ volume: 41 }, { volume: 60 }]);
});

test("a new value gets its own second to be shown", async () => {
  receive();
  release(50);
  await answer();
  await pass(500);
  release(60);
  await answer();

  await pass(600);

  expect(volume()?.value).toBe(60);
});

test("a wish goes one second after the last answer", async () => {
  receive();
  release(70);
  await pass(5_000);
  expect(volume()).not.toBeNull();
  await answer();
  await pass(999);
  expect(volume()).not.toBeNull();

  await pass(1);

  expect(volume()).toBeNull();
});

test("a dropped wish is not sent", async () => {
  receive();
  drag(41);
  drag(42);
  dropVolume();

  await answer();
  await pass(500);

  expect(sent()).toEqual([{ volume: 41 }]);
  expect(volume()).toBeNull();
});

test("a volume wish is shown in front of the server's value, and unmuted", () => {
  receive({}, { volume: 40, mute: true });
  const { result, rerender } = renderHook(() => useVolume());
  expect(result.current).toEqual({ volume: 40, muted: true });

  drag(70);
  rerender();

  expect(result.current).toEqual({ volume: 70, muted: false });
});

test("a position is reached only by an update that arrived after the request", async () => {
  receive({ positionMs: 20_000 });
  await pass(10);
  step(21_000);
  await answer();
  // Close enough, but older than the request.
  expect(position()).toMatchObject({ value: 21_000 });
  await pass(10);

  receive({ positionMs: 21_000 });

  expect(position()).toBeNull();
});

test("an update that is more than 1.5 s off does not reach a position", async () => {
  receive();
  step(70_000);
  await answer();
  await pass(10);

  receive({ positionMs: 68_000 });
  expect(position()).not.toBeNull();

  receive({ positionMs: 68_600 });
  expect(position()).toBeNull();
});

test("three quick one-second steps are not lost", async () => {
  receive({ positionMs: 20_000 });
  const { result, rerender } = renderHook(() => useProgress());
  for (const ms of [21_000, 22_000, 23_000]) {
    step(ms);
    rerender();
    expect(result.current.position).toBe(ms);
    await pass(30);
  }

  await answer();
  await pass(100);
  await answer();

  expect(sent().at(-1)).toEqual({ positionMs: 23_000 });
  expect(requests.map(({ path }) => path)).toContain("playback/seek");
});

test("a position goes when another song is current", async () => {
  receive();
  step(70_000);
  await answer();

  receive({ current: entry(2), positionMs: 0 });

  expect(position()).toBeNull();
});

test("a song that ends during a drag is not sought", async () => {
  receive();
  setPosition(70_000, { held: true, send: false });
  receive({ current: entry(2), positionMs: 0 });
  const { result } = renderHook(() => useProgress());
  expect(result.current.position).toBe(0);
  setPosition(80_000, { held: true, send: false });

  step(80_000);
  await pass(500);

  expect(requests).toHaveLength(0);
  expect(position()).toBeNull();
});

test("a position needs a current song", () => {
  receive({ state: "stopped", current: null, positionMs: 0 });

  step(5_000);

  expect(requests).toHaveLength(0);
  expect(position()).toBeNull();
});
