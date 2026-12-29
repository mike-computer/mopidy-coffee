import { expect, test } from "vitest";

import { entry, snapshot, state } from "../test/messages";
import { findVersion, parseMessage } from "./messages";

test("every kind of message is read", () => {
  const playing = state({
    playback: {
      state: "playing",
      current: entry(1, { album: "Record", lengthMs: null }),
      positionMs: 61_000,
      streamTitle: "Radio",
    },
    mixer: { volume: null, mute: null },
    queue: [entry(1)],
  });
  for (const message of [
    snapshot({ state: playing }),
    snapshot({ state: null }),
    { type: "update", busy: true },
    { type: "update", options: playing.options, queue: [] },
    { type: "ping" },
  ]) {
    expect(parseMessage(message)).toEqual(message);
  }
});

test("a message with another shape is refused", () => {
  for (const message of [
    null,
    { type: "news" },
    { type: "snapshot", version: "0.1.0", busy: false },
    { type: "update", queue: [{ tlid: 1 }] },
    { type: "update", mixer: null },
  ]) {
    expect(() => parseMessage(message)).toThrow();
  }
});

test("the version is found in a snapshot that is otherwise unreadable", () => {
  expect(
    findVersion({ type: "snapshot", version: "0.2.0", state: "other" }),
  ).toBe("0.2.0");
  expect(findVersion({ type: "ping" })).toBeNull();
  expect(findVersion("nonsense")).toBeNull();
});
