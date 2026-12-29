import { render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { act } from "react";

import { applyMessage, store } from "../../core/store";
import { entry, snapshot, state } from "../../test/messages";
import { QueueList } from "./QueueList";
import { Route, Through } from "./route";
import { Train } from "./Train";

/** Where a path runs: across and along the line. */
function coordinates(path: Element, way: "down" | "across") {
  const values = path
    .getAttribute("d")!
    .match(/-?[\d.]+/g)!
    .map(Number);
  return Array.from({ length: values.length / 2 }, (_, i) => {
    const [x, y] = [values[2 * i]!, values[2 * i + 1]!];
    return way === "down" ? { across: x, along: y } : { across: y, along: x };
  });
}

const jog = (element: Element, way: "down" | "across", end: string) =>
  element.querySelector(`[data-jog="${way}-${end}"] path`);

/** The points of a jog, as they are drawn. */
const points = (element: Element, way: "down" | "across", end: string) =>
  coordinates(jog(element, way, end)!, way);

/** Where a row's straight track runs, and how far before its edge it stops. */
function track(element: Element, way: "down" | "across", end: string) {
  const piece = element.querySelector<HTMLElement>(`.line-${way}`)!;
  const half = piece.querySelector<HTMLElement>(`.line-${end}`)!;
  return {
    own: piece.style.getPropertyValue("--own"),
    run: half.style.getPropertyValue("--run"),
  };
}

const LANES = [0, 1, 2, 3];
const pairs = LANES.flatMap((a) => LANES.map((b) => [a, b] as const));
const changes = pairs.filter(([a, b]) => a !== b);

/** Two neighbouring rows, on the lines `a` and `b`. */
function neighbours(a: number, b: number) {
  const above = render(<Route line={a} before={null} after={b} />);
  const below = render(<Route line={b} before={a} after={null} />);
  return {
    above: above.container,
    below: below.container,
    remove: () => {
      above.unmount();
      below.unmount();
    },
  };
}

test.each(["down", "across"] as const)(
  "neighbouring rows meet in the same lane position, going %s",
  (way) => {
    for (const [a, b] of changes) {
      const { above, below, remove } = neighbours(a, b);
      // The last point but one of a row's end, the second of the next start.
      const leaves = points(above, way, "out").at(-2)!;
      const enters = points(below, way, "in")[1]!;

      expect(leaves.along).toBe(24);
      expect(enters.along).toBe(0);
      expect(leaves.across).toBe(enters.across);
      remove();
    }
  },
);

test.each(["down", "across"] as const)(
  "rows in one lane run straight into each other, going %s",
  (way) => {
    for (const a of LANES) {
      const { above, below, remove } = neighbours(a, a);

      expect(jog(above, way, "out")).toBeNull();
      expect(jog(below, way, "in")).toBeNull();
      expect(track(above, way, "out")).toEqual(track(below, way, "in"));
      expect(track(above, way, "out").run).toBe("0px");
      remove();
    }
  },
);

test("a heading completes the change of lane, with its bends inside", () => {
  for (const [a, b] of pairs) {
    const views = [
      render(<Route line={a} before={null} after={b} />),
      render(<Through before={a} line={b} />),
      render(<Route line={b} before={a} after={null} headed />),
    ] as const;
    const [above, heading, below] = views.map(({ container }) => container) as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    const through = coordinates(heading.querySelector("path")!, "down");
    const [first, edge, bend, last] = [0, 1, 2, 3].map((i) => through[i]!);
    const own = Number.parseFloat(track(below, "down", "in").own);
    // Where the row above leaves: half-way between the two lanes.
    const lane = (container: Element) =>
      Number.parseFloat(track(container, "down", "out").own);
    const middle = (lane(above) + own) / 2;

    // It crosses the upper edge where the row above ends, at its slope.
    expect(edge).toEqual({ across: middle, along: 0 });
    expect(Math.abs(middle - first!.across)).toBe(a === b ? 0 : 10);
    // The bend is inside the heading, and then it runs straight down.
    expect(bend).toEqual({ across: own, along: Math.abs(own - middle) });
    expect(bend!.along).toBeLessThan(28 - 7);
    expect(last!.across).toBe(own);
    expect(last!.along).toBeGreaterThan(28);
    expect(jog(below, "down", "in")).toBeNull();
    // Across there is no heading, so the row draws its half as ever.
    expect(jog(below, "across", "in") === null).toBe(a === b);
    views.forEach((view) => {
      view.unmount();
    });
  }
});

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
  // The first item is the group's heading.
  const leaving = () => jog(screen.getAllByRole("listitem")[1]!, "down", "out");

  show("local:track:2");
  expect(leaving()).toBeNull();
  show("spotify:track:2");

  expect(leaving()).not.toBeNull();
});
