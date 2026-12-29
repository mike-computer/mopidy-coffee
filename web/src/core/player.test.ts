import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { State } from "../api/messages";
import { entry, snapshot, state } from "../test/messages";
import {
  next,
  playOrPause,
  previous,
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
