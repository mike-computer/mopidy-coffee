import { renderHook } from "@testing-library/react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import type { State } from "../api/messages";
import { entry, snapshot, state } from "../test/messages";
import {
  changeVolume,
  dropPosition,
  dropVolume,
  next,
  playOrPause,
  previous,
  seekBy,
  toggleMute,
  useMute,
  useProgress,
  useTransport,
} from "./player";
import { applyMessage, store } from "./store";

/** Requests are never answered: each command stays pending. */
const fetchMock = vi.fn<typeof fetch>(() => new Promise(() => {}));

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  store.setState(store.getInitialState(), true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const sent = () =>
  fetchMock.mock.calls.map(([url, init]) => [
    (url as URL).pathname,
    init?.body,
  ]);

function receive(
  playback: Partial<State["playback"]> = {},
  values: Partial<State> = {},
) {
  const current = entry(7);
  applyMessage(
    snapshot({
      state: state({
        playback: {
          state: "playing",
          current,
          positionMs: 0,
          streamTitle: null,
          ...playback,
        },
        queue: [current],
        ...values,
      }),
    }),
  );
}

test.each([
  ["playing", "playback/pause"],
  ["paused", "playback/play"],
  ["stopped", "playback/play"],
] as const)("play or pause follows the player (%s)", (player, path) => {
  receive({ state: player });

  playOrPause();

  expect(sent()).toEqual([[`/api/${path}`, "{}"]]);
});

test("next and previous name the current song, once while pending", () => {
  receive();

  next();
  next();
  previous();

  expect(sent()).toEqual([
    ["/api/playback/next", '{"tlid":7}'],
    ["/api/playback/previous", '{"tlid":7}'],
  ]);
});

test("nothing is sent when there is nothing to do", () => {
  receive(
    { state: "stopped", current: null },
    { queue: [], mixer: { volume: null, mute: null } },
  );
  const transport = renderHook(() => useTransport()).result.current;
  const mute = renderHook(() => useMute()).result.current;

  playOrPause();
  next();
  previous();
  toggleMute();

  expect(sent()).toEqual([]);
  expect(transport.play.disabled).toBe(true);
  expect(transport.next.disabled).toBe(true);
  expect(transport.previous.disabled).toBe(true);
  expect(mute.disabled).toBe(true);
});

test("play works with a queue and no current song", () => {
  receive({ state: "stopped", current: null });
  const transport = renderHook(() => useTransport()).result.current;

  expect(transport.play.disabled).toBe(false);
  expect(transport.next.disabled).toBe(true);
});

test("the mute button toggles", () => {
  receive({}, { mixer: { volume: 40, mute: true } });
  const { result, rerender } = renderHook(() => useMute());
  expect(result.current).toMatchObject({ label: "Mute", pressed: true });

  toggleMute();
  toggleMute();
  rerender();

  expect(sent()).toEqual([["/api/mixer/mute", '{"mute":false}']]);
  expect(result.current.pending).toBe(true);
});

test.each([
  ["a stream without a length", { current: entry(7, { lengthMs: null }) }],
  ["a stopped player", { state: "stopped" }],
  ["no current song", { current: null, state: "stopped" }],
] as const)("%s cannot be sought", (_, playback) => {
  receive(playback);

  expect(renderHook(() => useProgress()).result.current.canSeek).toBe(false);
});

describe("steps of the keyboard", () => {
  let requests: { path: string; body: unknown; answer: () => void }[] = [];

  // One clock for all of these: a wish remembers when it last sent.
  beforeAll(() => {
    vi.useFakeTimers();
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  beforeEach(async () => {
    await vi.advanceTimersByTimeAsync(1_000);
    requests = [];
    fetchMock.mockImplementation(
      (url, init) =>
        new Promise<Response>((resolve) => {
          requests.push({
            path: (url as URL).pathname.replace("/api/", ""),
            body: JSON.parse(init!.body as string),
            answer: () => {
              resolve(new Response(null, { status: 204 }));
            },
          });
        }),
    );
  });

  afterEach(async () => {
    // Nothing of one test may still be under way in the next.
    dropVolume();
    dropPosition();
    await answerAll();
    vi.restoreAllMocks();
    fetchMock.mockImplementation(() => new Promise(() => {}));
  });

  async function answerAll(): Promise<void> {
    for (let index = 0; index < requests.length; index++) {
      requests[index]!.answer();
      await vi.advanceTimersByTimeAsync(100);
    }
  }

  const last = (path: string) =>
    requests.filter((request) => request.path === path).at(-1)?.body;

  test("Quick presses add up", async () => {
    receive({ state: "paused", positionMs: 60_000 });

    const volumes = [changeVolume(5), changeVolume(5), changeVolume(5)];
    const positions = [seekBy(5_000), seekBy(5_000), seekBy(5_000)];
    await answerAll();

    expect(volumes).toEqual([55, 60, 65]);
    expect(positions).toEqual([65_000, 70_000, 75_000]);
    expect(last("mixer/volume")).toEqual({ volume: 65 });
    expect(last("playback/seek")).toEqual({ positionMs: 75_000 });
  });

  test("the volume stays between 0 and 100", () => {
    receive({}, { mixer: { volume: 98, mute: false } });

    expect(changeVolume(5)).toBe(100);
    expect(changeVolume(-200)).toBe(0);
  });

  test("Seeking forward does not skip the song", async () => {
    // The song is 3:33 long.
    receive({ state: "paused", positionMs: 210_000 });

    expect(seekBy(5_000)).toBe(212_000);
    expect(seekBy(5_000)).toBeNull();
    await answerAll();

    expect(requests.map(({ body }) => body)).toEqual([{ positionMs: 212_000 }]);
  });

  test("seeking back stops at the start", () => {
    receive({ state: "paused", positionMs: 2_000 });

    expect(seekBy(-5_000)).toBe(0);
  });

  test("a seek while playing sends a whole number", () => {
    const at = performance.now();
    const now = vi.spyOn(performance, "now").mockReturnValue(at + 0.25);
    receive({ positionMs: 60_000 });
    now.mockReturnValue(at + 500.75);

    seekBy(5_000);

    expect(last("playback/seek")).toEqual({ positionMs: 65_501 });
  });

  test.each<
    [string, Partial<State["playback"]>, Partial<State>, () => unknown]
  >([
    [
      "an empty queue",
      { current: null, state: "stopped" },
      { queue: [] },
      playOrPause,
    ],
    [
      "a song without a length",
      { current: entry(7, { lengthMs: null }) },
      {},
      () => seekBy(5_000),
    ],
    [
      "no mixer",
      {},
      { mixer: { volume: null, mute: null } },
      () => changeVolume(5),
    ],
  ])(
    "Keys that can do nothing send nothing: %s",
    (_, playback, values, key) => {
      receive(playback, values);

      expect(key() ?? false).toBe(false);
      expect(requests).toEqual([]);
    },
  );

  test("play or pause says whether it has sent something", async () => {
    receive();

    expect(playOrPause()).toBe(true);
    expect(playOrPause()).toBe(false);
    await answerAll();
  });
});
