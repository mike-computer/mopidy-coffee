/** A long queue is shortened, and what was played can be cleared, in every look. */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { applyMessage, store } from "../core/store";
import { findAxeViolations } from "../test/axe";
import { describeTemplates } from "../test/contract";
import { entry, snapshot, state } from "../test/messages";

/** The bodies that were sent. Every command is answered at once. */
let sent: [path: string, body: unknown][] = [];

beforeEach(() => {
  sent = [];
  vi.stubGlobal("fetch", (url: URL, init: RequestInit) => {
    const path = url.pathname.replace("/api/", "");
    sent.push([path, JSON.parse(init.body as string)]);
    return Promise.resolve(Response.json({ undo: "a-step" }));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const songs = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => entry(from + i));

/** Songs from `from` to `to`, of which `current` plays. */
function serve(
  [from, to]: [number, number],
  current: number,
  random = false,
): void {
  act(() => {
    applyMessage(
      snapshot({
        state: state({
          playback: {
            state: "paused",
            current: entry(current),
            positionMs: 0,
            streamTitle: null,
          },
          options: { ...state().options, random },
          queue: songs(from, to),
        }),
      }),
    );
  });
}

const shown = (container: Element) =>
  [...container.querySelectorAll<HTMLElement>("[data-tlid]")].map((row) =>
    Number(row.dataset.tlid),
  );
const range = (from: number, to: number) =>
  songs(from, to).map(({ tlid }) => tlid);

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const folds = () =>
  screen
    .queryAllByRole("button", { name: /^Show (all|fewer)/ })
    .map(({ textContent }) => textContent);
/** With the keys: a click without a pointer. */
const press = async (name: string | RegExp) => {
  const pressed = button(name);
  pressed.focus();
  fireEvent.click(pressed, { detail: 0 });
  // The answer to a command.
  await act(() => Promise.resolve());
};

describeTemplates("a long queue is shortened", (show) => {
  test("a long queue shows what matters now", async () => {
    const { container } = await show();
    serve([1, 40], 15);

    expect(shown(container)).toEqual(range(14, 25));
    expect(folds()).toEqual(["Show all 14", "Show all 25"]);
    expect(screen.getByText(/^25 (songs|to come)$/)).toBeTruthy();
    expect(screen.queryByText("End of the queue")).toBeNull();
    expect(await findAxeViolations(container)).toEqual([]);
  });

  test("a group is unfolded and folded", async () => {
    const { container } = await show();
    serve([1, 40], 15);

    await press("Show all 14 played songs");
    expect(shown(container)).toEqual(range(1, 25));
    serve([1, 40], 16);
    expect(shown(container)).toEqual(range(1, 26));
    expect(await findAxeViolations(container)).toEqual([]);

    await press("Show fewer played songs");
    expect(shown(container)).toEqual(range(15, 26));
  });

  test("an unfolded group that has become short is folded again", async () => {
    const { container } = await show();
    serve([1, 40], 15);
    await press("Show all 14 played songs");
    await press("Show all 25 songs to come");

    // The played songs are cleared, and later others have been played.
    serve([15, 40], 15);
    serve([15, 60], 30);

    expect(shown(container)).toEqual(range(29, 60));
  });

  test("consume mode does not fold what was unfolded", async () => {
    const { container } = await show();
    serve([1, 40], 1);
    await press("Show all 39 songs to come");

    // The queue comes first, without the song that still plays.
    serve([2, 40], 1);
    serve([2, 40], 2);

    expect(shown(container)).toEqual(range(2, 40));
  });

  test("removing the last shown song hands the focus to the one that follows", async () => {
    await show();
    serve([1, 40], 15);
    button("Remove Song 25").focus();

    act(() => {
      store.setState(({ player }) => ({
        player: player && {
          ...player,
          queue: player.queue.filter(({ tlid }) => tlid !== 25),
        },
      }));
    });
    await act(() => Promise.resolve());

    expect(document.activeElement).toBe(button("Remove Song 26"));
  });

  test("the focus goes on at the first song that was hidden", async () => {
    const { container } = await show();
    serve([1, 40], 15);

    await press("Show all 25 songs to come");

    expect(shown(container)).toEqual(range(14, 40));
    expect((document.activeElement as HTMLElement).dataset.tlid).toBe("26");
  });

  test("one hidden song is shown instead of a button", async () => {
    const { container } = await show();
    serve([1, 14], 3);

    expect(shown(container)).toEqual(range(1, 14));
    expect(folds()).toEqual([]);
  });

  test("a long queue in random mode", async () => {
    const { container } = await show();
    serve([1, 40], 15, true);

    expect(shown(container)).toEqual(range(15, 25));
    expect(folds()).toEqual(["Show all 40"]);
    expect(screen.queryByRole("button", { name: "Clear played" })).toBeNull();

    serve([1, 40], 39, true);
    expect(shown(container)).toEqual(range(30, 40));

    await press("Show all 40 songs in the queue");
    expect(shown(container)).toEqual(range(1, 40));
  });

  test("a song that is moved out of the shown part stays in sight", async () => {
    const { container } = await show();
    serve([1, 40], 15);

    await press("Move Song 25");
    await press("Move Song 25 later");

    const after = [...range(14, 24), 26, 25, ...range(27, 40)];
    expect(shown(container)).toEqual(after);
    expect(button("Move Song 25 later")).toBe(document.activeElement);
  });
});

describeTemplates("what was played can be cleared", (show) => {
  test("played songs are cleared from the page", async () => {
    await show();
    serve([1, 4], 3);

    await press("Clear played");

    expect(sent).toEqual([["queue/clear", { only: "played" }]]);
    expect(screen.getByText("Played songs cleared")).toBeTruthy();
    expect(button("Undo")).toBeTruthy();

    serve([3, 4], 3);

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Queue", hidden: true }),
    );
  });

  test("nothing was played", async () => {
    await show();
    serve([1, 4], 1);

    expect(screen.queryByRole("button", { name: "Clear played" })).toBeNull();
  });
});
