import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { State } from "../api/messages";
import { entry, snapshot, state } from "../test/messages";
import { applyMessage, store } from "./store";
import { useWaits } from "./waits";

const minutes = (count: number) => count * 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  store.setState(store.getInitialState(), true);
});

afterEach(() => {
  vi.useRealTimers();
});

const current = entry(2, { lengthMs: minutes(4) });
const queue = [
  entry(1),
  current,
  entry(3, { lengthMs: minutes(5) }),
  entry(4, { lengthMs: minutes(5) }),
  entry(5),
];

function receive(
  values: Partial<State["playback"]> = {},
  options: Partial<State["options"]> = {},
  entries = queue,
) {
  act(() => {
    applyMessage(
      snapshot({
        state: state({
          playback: {
            state: "playing",
            current,
            positionMs: minutes(1),
            streamTitle: null,
            ...values,
          },
          options: { ...state().options, ...options },
          queue: entries,
        }),
      }),
    );
  });
}

/** The waiting times of the entries, by `tlid`. */
function waits(entries = queue) {
  const { result } = renderHook(() => useWaits(entries));
  return () => Object.fromEntries(result.current);
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

test("songs to come show how long they wait", () => {
  receive();

  expect(waits()()).toEqual({ 3: "in 3 min", 4: "in 8 min", 5: "in 13 min" });
});

test("the waiting time counts down", async () => {
  receive();
  const shown = waits();

  await pass(minutes(1));

  expect(shown()[3]).toBe("in 2 min");
  await pass(minutes(2) - 30_000);
  expect(shown()[3]).toBe("in 1 min");
});

test.each([
  ["playback is paused", { state: "paused" }, {}],
  ["playback is stopped", { state: "stopped" }, {}],
  ["random is on", {}, { random: true }],
  ["single is on", {}, { single: true }],
  [
    "the current song has no length",
    { current: entry(2, { lengthMs: null }) },
    {},
  ],
  ["no song is current", { current: null }, {}],
] as const)(
  "a waiting time that cannot be known is left out: %s",
  (_, playback, options) => {
    receive(playback, options);

    expect(waits()()).toEqual({});
  },
);

test("waiting times come back when they can be known again", async () => {
  receive({}, { single: true });
  const shown = waits();
  await pass(minutes(2));
  expect(vi.getTimerCount()).toBe(0);

  // Only the options change: the position is as old as before.
  act(() => {
    store.setState(({ player }) => ({
      player: player && {
        ...player,
        options: { ...player.options, single: false },
      },
    }));
  });
  await pass(1);

  expect(shown()[3]).toBe("in 1 min");
});

test("a song without a length hides the times behind it", () => {
  const entries = [
    current,
    entry(3, { lengthMs: minutes(5) }),
    entry(4, { lengthMs: null }),
    entry(5),
  ];
  receive({}, {}, entries);

  expect(waits(entries)()).toEqual({ 3: "in 3 min", 4: "in 8 min" });
});

test("long waits are shown in hours", () => {
  const long = entry(1, { lengthMs: minutes(90) });
  const entries = [
    long,
    entry(2, { lengthMs: minutes(1) }),
    entry(3, { lengthMs: minutes(600 - 91) }),
    entry(4),
  ];
  receive({ current: long, positionMs: 0 }, {}, entries);

  expect(waits(entries)()).toEqual({
    2: "in 90 min",
    3: "in 2 h",
    4: "in 10 h",
  });
});
