import { render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { act } from "react";

import { applyMessage, store } from "../../core/store";
import { entry, snapshot, state } from "../../test/messages";
import { QueueList } from "./QueueList";
import { Route } from "./route";
import { Train } from "./Train";

/** The points of a jog, as they are drawn: across and along the line. */
function points(element: Element, way: "down" | "across", end: string) {
  const path = element.querySelector(`[data-jog="${way}-${end}"] path`)!;
  const values = path
    .getAttribute("d")!
    .match(/-?[\d.]+/g)!
    .map(Number);
  return Array.from({ length: values.length / 2 }, (_, i) => {
    const [x, y] = [values[2 * i]!, values[2 * i + 1]!];
    return way === "down" ? { across: x, along: y } : { across: y, along: x };
  });
}

test.each(["down", "across"] as const)(
  "neighbouring rows meet in the same lane position, going %s",
  (way) => {
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) {
        const above = render(<Route line={a} before={null} after={b} />);
        const below = render(<Route line={b} before={a} after={null} />);
        // The last point but one of a row's end, the second of the next start.
        const leaves = points(above.container, way, "out").at(-2)!;
        const enters = points(below.container, way, "in")[1]!;

        expect(leaves.along).toBe(24);
        expect(enters.along).toBe(0);
        expect(leaves.across).toBe(enters.across);
        above.unmount();
        below.unmount();
      }
    }
  },
);

afterEach(() => {
  vi.useRealTimers();
  store.setState(store.getInitialState(), true);
});

test.each([
  [null, "0"],
  [100_000, "0.05"],
])("the train stands still without a length: %s", (lengthMs, expected) => {
  vi.useFakeTimers({
    toFake: ["setInterval", "clearInterval", "performance"],
  });
  const current = entry(1, { lengthMs });
  const { container } = render(<Train />);
  act(() => {
    applyMessage(
      snapshot({
        state: state({
          playback: {
            state: "playing",
            current,
            positionMs: 0,
            streamTitle: null,
          },
          queue: [current],
        }),
      }),
    );
  });
  act(() => {
    vi.advanceTimersByTime(5_000);
  });

  expect(
    (container.firstElementChild as HTMLElement).style.getPropertyValue("--f"),
  ).toBe(expected);
});

test("a row follows a neighbour whose source changes", () => {
  const show = (neighbour: string) => {
    act(() => {
      applyMessage(
        snapshot({
          state: state({
            queue: [
              entry(1, { uri: "local:track:1" }),
              entry(2, { uri: neighbour }),
            ],
          }),
        }),
      );
    });
  };
  render(<QueueList />);
  const leaving = () =>
    points(screen.getAllByRole("listitem")[0]!, "down", "out").at(-2);

  show("local:track:2");
  const straight = leaving();
  show("spotify:track:2");

  expect(leaving()).not.toEqual(straight);
});
