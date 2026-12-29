import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";

import { App } from "./App";
import { applyMessage, type AppStatus, store } from "./core/store";
import { findAxeViolations } from "./test/axe";
import { entry, snapshot, state } from "./test/messages";

beforeEach(() => {
  store.setState(store.getInitialState(), true);
});

const song = entry(1, {
  title: "Black Coffee",
  artists: ["Ella", "Peggy"],
  lengthMs: 213_000,
});
const paused = state({
  playback: {
    state: "paused",
    current: song,
    positionMs: 61_000,
    streamTitle: null,
  },
  queue: [song, entry(2), entry(3)],
});

/** Bring the page into a status, as the server and the connection would. */
const enter: Record<AppStatus, () => void> = {
  connecting: () => {},
  waiting: () => {
    applyMessage(snapshot({ state: null }));
  },
  live: () => {
    applyMessage(snapshot({ state: paused }));
  },
  busy: () => {
    applyMessage(snapshot({ state: paused, busy: true }));
  },
  reconnecting: () => {
    applyMessage(snapshot({ state: paused }));
    store.setState({ connection: "reconnecting" });
  },
};

const words: Record<AppStatus, string> = {
  connecting: "Connecting to Mopidy…",
  waiting: "Waiting for Mopidy to answer…",
  live: "Connected",
  busy: "Mopidy is busy. Changes may take a while.",
  reconnecting: "Connection lost. Reconnecting…",
};

const statuses: AppStatus[] = [
  "connecting",
  "waiting",
  "live",
  "busy",
  "reconnecting",
];

test("the placeholder page shows live state", () => {
  enter.live();
  render(<App />);

  expect(screen.getByRole("heading").textContent).toBe("Mopidy Coffee");
  expect(screen.getByText("Black Coffee")).toBeTruthy();
  expect(screen.getByText("Ella, Peggy")).toBeTruthy();
  expect(screen.getByText("1:01 / 3:33")).toBeTruthy();
  expect(screen.getByText("3 songs in the queue")).toBeTruthy();
});

test.each(statuses)(
  "the placeholder page explains missing state (%s)",
  (status) => {
    render(<App />);
    act(enter[status]);

    expect(screen.getByRole("status").textContent).toBe(words[status]);
    const hasState = !["connecting", "waiting"].includes(status);
    expect(screen.queryByText("Black Coffee") !== null).toBe(hasState);
    expect(screen.queryByText(/queue/) !== null).toBe(hasState);

    act(() => {
      applyMessage({ type: "update", queue: [] });
    });
    expect(screen.queryByText("The queue is empty") !== null).toBe(hasState);
  },
);

test("an empty queue and a single song are described in words", () => {
  applyMessage(snapshot());
  render(<App />);
  expect(screen.getByText("Nothing is playing")).toBeTruthy();
  expect(screen.getByText("The queue is empty")).toBeTruthy();

  act(() => {
    applyMessage({ type: "update", queue: [song] });
  });
  expect(screen.getByText("1 song in the queue")).toBeTruthy();
});

test("a track without artists or length shows only what is known", () => {
  const stream = entry(1, { title: "Radio", artists: [], lengthMs: null });
  applyMessage(
    snapshot({
      state: state({ playback: { ...paused.playback, current: stream } }),
    }),
  );
  render(<App />);

  expect(screen.getByText("1:01")).toBeTruthy();
  expect(screen.getAllByRole("paragraph").map((p) => p.textContent)).toEqual([
    "Radio",
    "1:01",
    "The queue is empty",
  ]);
});

test.each(statuses)(
  "the placeholder page is accessible in every status (%s)",
  async (status) => {
    enter[status]();
    const { container } = render(<App />);

    expect(await findAxeViolations(container)).toEqual([]);
  },
);
