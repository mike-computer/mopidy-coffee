import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { State } from "../api/messages";
import { entry, snapshot, state } from "../test/messages";
import { formatTime, spokenTime, usePosition } from "./position";
import { applyMessage, store, useAppState } from "./store";

beforeEach(() => {
  vi.useFakeTimers();
  store.setState(store.getInitialState(), true);
});

afterEach(() => {
  vi.useRealTimers();
});

function receive(playback: Partial<State["playback"]>) {
  const { playback: stopped } = state();
  applyMessage(
    snapshot({
      state: state({
        playback: { ...stopped, current: entry(1), ...playback },
        queue: [entry(1), entry(2)],
      }),
    }),
  );
}

function Position() {
  return <output>{usePosition()}</output>;
}

const shown = () => screen.getByRole("status").textContent;

function seconds(count: number) {
  act(() => {
    vi.advanceTimersByTime(count * 1000);
  });
}

test("the position advances while playing", () => {
  receive({ state: "playing", positionMs: 10_000 });
  render(<Position />);
  expect(shown()).toBe("10000");

  seconds(2);

  expect(shown()).toBe("12000");
});

test("the position stands still while paused", () => {
  receive({ state: "paused", positionMs: 10_000 });
  render(<Position />);

  expect(vi.getTimerCount()).toBe(0);
  seconds(2);

  expect(shown()).toBe("10000");
});

test("the position stops at the end of the track", () => {
  receive({
    state: "playing",
    current: entry(1, { lengthMs: 100_000 }),
    positionMs: 99_000,
  });
  render(<Position />);

  seconds(5);

  expect(shown()).toBe("100000");
});

test("the position of a track without a length keeps running", () => {
  receive({
    state: "playing",
    current: entry(1, { lengthMs: null }),
    positionMs: 10_000,
  });
  render(<Position />);

  seconds(5);

  expect(shown()).toBe("15000");
});

test("a new position from the server is shown at once", () => {
  receive({ state: "playing", positionMs: 10_000 });
  render(<Position />);
  seconds(2);

  act(() => {
    receive({ state: "playing", positionMs: 50_000 });
  });
  expect(shown()).toBe("50000");

  act(() => {
    receive({ state: "paused", positionMs: 51_000 });
  });
  expect(shown()).toBe("51000");
  expect(vi.getTimerCount()).toBe(0);
});

test("a component that appears later shows the time that has passed", () => {
  receive({ state: "playing", positionMs: 10_000 });
  seconds(5);

  render(<Position />);

  expect(shown()).toBe("15000");
});

test("there is no position without a current track", () => {
  receive({ current: null });
  render(<Position />);

  expect(shown()).toBe("");
});

test("the moving position does not re-render the queue", () => {
  const queueRendered = vi.fn();
  function Queue() {
    queueRendered();
    return <p>{useAppState((app) => app.player?.queue.length)} songs</p>;
  }
  receive({ state: "playing", positionMs: 10_000 });
  render(
    <>
      <Position />
      <Queue />
    </>,
  );

  seconds(5);

  expect(shown()).toBe("15000");
  expect(queueRendered).toHaveBeenCalledTimes(1);
});

test("the timer ends with the component", () => {
  receive({ state: "playing" });
  const { unmount } = render(<Position />);
  expect(vi.getTimerCount()).toBe(1);

  unmount();

  expect(vi.getTimerCount()).toBe(0);
});

test("times are formatted for people", () => {
  expect(formatTime(0)).toBe("0:00");
  expect(formatTime(61_000)).toBe("1:01");
  expect(formatTime(59_999)).toBe("0:59");
  expect(formatTime(3_600_000 + 62_000)).toBe("1:01:02");
  expect(formatTime(36_000_000)).toBe("10:00:00");
});

test("times are spoken in words", () => {
  expect(spokenTime(0)).toBe("0 seconds");
  expect(spokenTime(1)).toBe("1 second");
  expect(spokenTime(35)).toBe("35 seconds");
  expect(spokenTime(60)).toBe("1 minute");
  expect(spokenTime(95)).toBe("1 minute 35");
  expect(spokenTime(228)).toBe("3 minutes 48");
  expect(spokenTime(3725)).toBe("1 hour 2 minutes 5");
  expect(spokenTime(3605)).toBe("1 hour 5 seconds");
  expect(spokenTime(7200)).toBe("2 hours");
});
