import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { useQueue } from "../core/queue";
import { applyMessage, type Entry, store } from "../core/store";
import { findAxeViolations } from "../test/axe";
import { entry, snapshot, state } from "../test/messages";
import {
  ModeButtons,
  PlayEntry,
  QueueToolButtons,
  RowActions,
  type RowIcons,
} from "./QueueControls";

const icons: RowIcons = {
  remove: "x",
  move: "=",
  front: "F",
  earlier: "<",
  later: ">",
  done: "ok",
};

const [a, b, c, d] = [1, 2, 3, 4].map((tlid) => entry(tlid)) as [
  Entry,
  Entry,
  Entry,
  Entry,
];

/** The queue as a template shows it: the first song is current. */
function List() {
  const queue = useQueue();
  return (
    <>
      <h2 tabIndex={-1} data-queue-heading="">
        Queue
      </h2>
      <ol>
        {queue?.map((each, index) => (
          <li key={each.tlid} data-tlid={each.tlid}>
            <div data-card="">
              <RowActions
                entry={each}
                state={index ? "next" : "current"}
                className="flex"
                icons={icons}
              />
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

function serve(queue: Entry[]) {
  act(() => {
    applyMessage(
      snapshot({
        state: state({
          playback: {
            state: "playing",
            current: queue[0] ?? null,
            positionMs: 0,
            streamTitle: null,
          },
          queue,
        }),
      }),
    );
  });
}

beforeEach(() => {
  store.setState(store.getInitialState(), true);
  // Never answered: the tests are about the page before the answer.
  vi.stubGlobal("fetch", () => new Promise(() => undefined));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const button = (name: string) => screen.getByRole("button", { name });
const find = (name: string) => screen.queryByRole("button", { name });
const press = (name: string) => {
  act(() => {
    button(name).focus();
  });
  fireEvent.click(button(name));
};

test("the focus follows a song that is moved", async () => {
  serve([a, b, c, d]);
  const { container } = render(<List />);

  press("Move Song 4");
  expect(document.activeElement).toBe(button("Move Song 4 earlier"));
  expect(find("Remove Song 4")).toBeNull();
  expect(await findAxeViolations(container)).toEqual([]);

  press("Move Song 4 earlier");
  expect(document.activeElement).toBe(button("Move Song 4 earlier"));
  expect(screen.getByRole("status").textContent).toBe("2 of 3");

  press("Move Song 4 earlier");
  expect(document.activeElement).toBe(button("Move Song 4 earlier"));
  expect(screen.getByRole("status").textContent).toBe("1 of 3");

  press("Done moving Song 4");
  expect(document.activeElement).toBe(button("Move Song 4"));
});

test.each([
  ["the entry after it", c, "Remove Song 4", [a, b, d]],
  ["the one before it when it was the last one", d, "Remove Song 3", [a, b, c]],
])("removing with the keyboard keeps the place: %s", (_, gone, heir, left) => {
  serve([a, b, c, d]);
  render(<List />);
  act(() => {
    button(`Remove ${gone.title}`).focus();
  });

  serve(left);

  expect(document.activeElement).toBe(button(heir));
});

test("removing with the keyboard keeps the place: the queue's heading", () => {
  serve([a]);
  render(<List />);
  act(() => {
    button("Remove Song 1").focus();
  });

  serve([]);

  expect(document.activeElement).toBe(screen.getByRole("heading"));
});

/** A pointer that goes down on the button, moves this far and is lifted. */
function drag(name: string, distance: number) {
  const at = { pointerId: 1, isPrimary: true, button: 0, clientX: 10 };
  fireEvent.pointerDown(button(name), { ...at, clientY: 10 });
  fireEvent.pointerMove(window, { ...at, clientY: 10 + distance });
  fireEvent.pointerUp(window, { ...at, clientY: 10 + distance });
}

const opened = () => find("Done moving Song 3") !== null;

test("the click that ends a drag opens nothing", () => {
  serve([a, b, c]);
  render(<List />);

  drag("Move Song 3", 40);
  fireEvent.click(button("Move Song 3"), { detail: 1 });

  expect(opened()).toBe(false);
});

test.each([
  [
    "the next press",
    () => {
      drag("Move Song 3", 40);
      fireEvent.click(button("Move Song 3"), { detail: 1 });
      drag("Move Song 3", 3);
      fireEvent.click(button("Move Song 3"), { detail: 1 });
    },
  ],
  [
    // Keys and screen readers bring no pointer, and `detail` 0.
    "a key",
    () => {
      drag("Move Song 3", 40);
      fireEvent.click(button("Move Song 3"), { detail: 0 });
    },
  ],
  [
    // A drag with a finger ends without a click.
    "a tap after a drag without a click",
    () => {
      drag("Move Song 3", 40);
      drag("Move Song 3", 0);
      fireEvent.click(button("Move Song 3"), { detail: 1 });
    },
  ],
])("after a drag, %s opens the move buttons", (_, use) => {
  serve([a, b, c]);
  render(<List />);

  use();

  expect(opened()).toBe(true);
});

test("only the songs to come have a button to move them", () => {
  serve([a, b]);
  render(<List />);

  expect(find("Move Song 1")).toBeNull();
  expect(button("Remove Song 1")).toBeTruthy();
  expect(button("Move Song 2")).toBeTruthy();
});

test("the move buttons say where a song can still go", () => {
  serve([a, b, c]);
  render(<List />);

  press("Move Song 2");

  const disabled = (name: string) =>
    button(name).getAttribute("aria-disabled") === "true";
  expect(disabled("Move Song 2 to the front")).toBe(true);
  expect(disabled("Move Song 2 earlier")).toBe(true);
  expect(disabled("Move Song 2 later")).toBe(false);
});

test("the buttons of the queue are named, and the modes show whether they are on", () => {
  serve([a, b, c]);
  act(() => {
    store.setState(({ player }) => ({
      player: player && {
        ...player,
        options: { ...player.options, repeat: true },
      },
    }));
  });

  render(
    <>
      <PlayEntry entry={b} state="next" className="flex">
        drawing
      </PlayEntry>
      <QueueToolButtons
        className="flex"
        icons={{ shuffle: null, clear: null }}
      />
      <ModeButtons
        className="flex"
        icons={{ repeat: null, random: null, single: null, consume: null }}
      />
    </>,
  );

  expect(button("Play Song 2")).toBeTruthy();
  expect(button("Shuffle")).toBeTruthy();
  expect(button("Clear")).toBeTruthy();
  expect(button("Repeat").getAttribute("aria-pressed")).toBe("true");
  expect(button("Random").getAttribute("aria-pressed")).toBe("false");
  expect(button("Single").getAttribute("title")).toBe(
    "Stop after the current song",
  );
  expect(button("Consume")).toBeTruthy();
});

test("removing with the keyboard keeps the place when several songs go", () => {
  serve([a, b, c, d]);
  render(<List />);
  act(() => {
    button("Remove Song 3").focus();
  });

  serve([a, b]);

  expect(document.activeElement).toBe(button("Remove Song 2"));
});
