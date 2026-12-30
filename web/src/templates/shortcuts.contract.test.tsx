/** The keys of every look. What a real browser does is checked in `layout`. */
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { State } from "../api/messages";
import { forgetAdded } from "../core/add";
import { dismissNotice } from "../core/notice";
import { closeSearch, searchDepth } from "../core/search-page";
import { applyMessage } from "../core/store";
import { describeTemplates } from "../test/contract";
import { entry, snapshot, state } from "../test/messages";
import {
  album,
  answered,
  artist,
  complete,
  fakeSources,
  start,
  track,
} from "../test/search";

let server: ReturnType<typeof fakeSources>;

beforeEach(() => {
  server = fakeSources();
});

afterEach(async () => {
  if (vi.isFakeTimers()) {
    // A value that waits to be sent would stay for ever with the real clock.
    act(() => {
      vi.runOnlyPendingTimers();
    });
    vi.useRealTimers();
  }
  act(closeSearch);
  await closed();
  // A request that is never answered would hold back those of the next test.
  for (let index = 0; index < server.commands.length; index++) {
    await answer(index, 204);
  }
  act(dismissNotice);
  vi.unstubAllGlobals();
});

/** Until the browser has gone back, which takes a moment. */
const closed = () =>
  waitFor(() => {
    expect(searchDepth()).toBe(0);
  });

const settled = () =>
  new Promise((resolve) => {
    setTimeout(resolve);
  });

const answer = (index: number, status: number, json?: unknown) =>
  act(async () => {
    server.commands[index]!.answer(status, json);
    await Promise.resolve();
    await Promise.resolve();
  });

/** Time that only the test moves; a wish keeps the real clock. */
function holdTime(): void {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
}

const pass = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

const paths = () => server.commands.map(({ path }) => path);
const bodyOf = (path: string) =>
  server.commands.find((command) => command.path === path)?.body;

const song = (tlid: number) => entry(tlid, { title: `Song ${String(tlid)}` });

function serve(
  playback: Partial<State["playback"]> = {},
  values: Partial<State> = {},
): void {
  const queue = values.queue ?? [1, 2, 3, 4, 5].map(song);
  act(() => {
    applyMessage(
      structuredClone(
        snapshot({
          state: state({
            playback: {
              state: "paused",
              current: queue[0] ?? null,
              positionMs: 60_000,
              streamTitle: null,
              ...playback,
            },
            ...values,
            queue,
          }),
        }),
      ),
    );
  });
}

type Press = KeyboardEventInit | string;

/** A key on what has the focus. False when the browser's action is prevented. */
const press = (key: Press) =>
  fireEvent.keyDown(
    document.activeElement ?? document.body,
    typeof key === "string" ? { key } : key,
  );

const dialog = () => screen.getByRole("dialog", { name: "Search" });
const results = () => within(dialog()).getByRole("region", { name: "Results" });
const field = () =>
  within(dialog()).getByRole<HTMLInputElement>("textbox", {
    name: "Song, artist, album or link",
  });
const slider = (name: string) => screen.getAllByRole("slider", { name })[0]!;

/** What the message plates say, on the page or in the dialog. */
const messages = (within_?: HTMLElement) =>
  (within_ ? within(within_) : screen)
    .getAllByRole("status")
    .map((status) => status.textContent)
    .join("|");

function openSearchByClick(): void {
  fireEvent.click(
    screen.getAllByRole("button", { name: /^(Find a song|Search$)/ })[0]!,
  );
}

async function searched(...lines: unknown[]): Promise<void> {
  openSearchByClick();
  fireEvent.change(field(), { target: { value: "mua" } });
  fireEvent.submit(field().form!);
  await act(async () => {
    for (const line of [start(["local"]), ...lines, complete]) {
      server.requests.at(-1)!.send(line);
    }
    await settled();
  });
}

const found = answered("local", {
  tracks: [track("local:1"), track("local:2"), track("local:3")],
});

const everything = answered("local", {
  tracks: [track("local:1"), track("local:2")],
  artists: [artist("Muse")],
  albums: [album("Origin")],
});

/** The row of the queue or of the results that has the focus itself. */
const focused = () => {
  const element = document.activeElement!;
  return element.matches("[data-pick]") ? element : null;
};
const focusedTlid = () => focused()?.getAttribute("data-tlid") ?? null;
const rowOf = (tlid: number) =>
  document.querySelector<HTMLElement>(`[data-tlid="${String(tlid)}"]`)!;

const sent = () => server.commands.map(({ path, body }) => [path, body]);

describeTemplates("keyboard shortcuts", (show) => {
  async function ready(
    playback: Partial<State["playback"]> = {},
    values: Partial<State> = {},
  ) {
    const view = await show();
    serve(playback, values);
    return view;
  }

  test("The player keys work on the page", async () => {
    await ready({ state: "playing" });

    press(" ");
    press("ArrowRight");
    press("+");

    await waitFor(() => {
      expect(paths()).toHaveLength(3);
    });
    expect(paths().toSorted()).toEqual([
      "mixer/volume",
      "playback/pause",
      "playback/seek",
    ]);
    // The song plays on while the test runs.
    const to = bodyOf("playback/seek")!["positionMs"] as number;
    expect(Math.floor(to / 1000)).toBe(65);
    expect(bodyOf("mixer/volume")).toEqual({ volume: 55 });
  });

  test("The player keys work in the search popup", async () => {
    await ready({ state: "playing" });
    await searched(found);
    expect(document.activeElement).toBe(results());

    press(" ");
    press("ArrowLeft");
    press("-");

    await waitFor(() => {
      expect(paths()).toHaveLength(3);
    });
    expect(paths().toSorted()).toEqual([
      "mixer/volume",
      "playback/pause",
      "playback/seek",
    ]);
    expect(dialog()).toBeTruthy();
    expect(within(dialog()).getByText("Title of local:1")).toBeTruthy();
  });

  test("Typing is never a shortcut", async () => {
    await ready();
    openSearchByClick();
    expect(document.activeElement).toBe(field());

    const passed = [...Array.from("1 + 2 / 3 - ?"), "ArrowLeft"].map((key) =>
      press(key),
    );
    await act(settled);

    expect(passed).not.toContain(false);
    expect(paths()).toEqual([]);
    expect(document.activeElement).toBe(field());
  });

  test("Browser and screen reader keys stay theirs", async () => {
    await ready({ state: "playing" });

    const passed = [
      { key: "+", metaKey: true },
      { key: "-", ctrlKey: true },
      { key: "ArrowRight", metaKey: true },
      { key: "ArrowLeft", altKey: true },
      { key: " ", shiftKey: true },
      { key: "ArrowRight", ctrlKey: true, altKey: true },
    ].map((key) => press(key));
    await act(settled);

    expect(passed).not.toContain(false);
    expect(paths()).toEqual([]);
  });

  test("A slider keeps its arrow keys", async () => {
    await ready();
    act(() => {
      slider("Volume").focus();
    });

    const passed = press("ArrowRight");
    await act(settled);

    expect(passed).toBe(true);
    expect(paths()).toEqual([]);
  });

  test("A held key goes on for volume and seeking only", async () => {
    await ready({ state: "playing" });

    press({ key: " " });
    // Answered, so that another command could be sent.
    await answer(0, 204);
    const repeated = press({ key: " ", repeat: true });

    // Prevented all the same, or the page would scroll.
    expect(repeated).toBe(false);
    expect(paths()).toEqual(["playback/pause"]);
  });

  test("the slash opens the search and stays out of the field", async () => {
    await ready();

    const passed = press("/");

    expect(passed).toBe(false);
    expect(document.activeElement).toBe(field());
    press("Escape");
    await closed();
  });

  test("A key is answered where its control is hidden", async () => {
    await ready();
    openSearchByClick();
    act(() => {
      field().blur();
    });
    holdTime();

    press("+");
    expect(messages(dialog())).toContain("Volume 55");
    press("ArrowRight");
    expect(messages(dialog())).toContain("1:05");

    pass(1_499);
    expect(messages(dialog())).toContain("1:05");
    pass(1);
    expect(messages(dialog())).not.toContain("1:05");
  });

  test("The offer to undo comes back", async () => {
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Remove Song 3" }));
    await answer(0, 200, { undo: "a-step" });
    const undo = screen.getByRole("button", { name: "Undo" });
    act(() => {
      undo.focus();
    });
    holdTime();

    press("+");

    expect(messages()).toContain("Volume 55");
    expect(messages()).not.toContain("Song removed");
    expect(document.activeElement).toBe(undo);
    pass(1_500);
    expect(messages()).toContain("Song removed");
    expect(document.activeElement).toBe(undo);
    expect(screen.getByRole("button", { name: "Undo" })).toBe(undo);
  });

  test("A failure comes first", async () => {
    await ready({ state: "playing" });

    press(" ");
    expect(messages()).toContain("Pause");
    await answer(0, 500);

    expect(messages()).toContain("That did not work. Try again.");
  });

  test("Down enters the queue at the current song", async () => {
    const queue = Array.from({ length: 30 }, (_, i) => song(i + 1));
    await ready({ current: queue[19]! }, { queue });
    expect(document.activeElement).toBe(document.body);

    press("ArrowDown");
    expect(focusedTlid()).toBe("20");
    press("ArrowDown");
    expect(focusedTlid()).toBe("21");
    press("ArrowUp");
    press("ArrowUp");
    expect(focusedTlid()).toBe("19");
  });

  test("Down stays at the last song and Up at the first", async () => {
    await ready({}, { queue: [song(1), song(2)] });

    press("ArrowDown");
    press("ArrowUp");
    expect(focusedTlid()).toBe("1");
    press("ArrowDown");
    press("ArrowDown");
    expect(focusedTlid()).toBe("2");
  });

  test("Enter plays the song that was reached", async () => {
    await ready();

    press("ArrowDown");
    press("ArrowDown");
    press("Enter");

    expect(sent()).toEqual([["queue/play", { tlid: 2 }]]);
  });

  test("Songs are removed one after another", async () => {
    await ready();
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowDown");
    expect(focusedTlid()).toBe("3");

    press("Backspace");
    await answer(0, 200, { undo: "a-step" });
    serve({}, { queue: [1, 2, 4, 5].map(song) });
    expect(focusedTlid()).toBe("4");
    press("Delete");

    expect(sent()).toEqual([
      ["queue/remove", { tlid: 3 }],
      ["queue/remove", { tlid: 4 }],
    ]);
  });

  test("A song is moved with the keyboard", async () => {
    const view = await ready();
    const order = () =>
      [...view.container.querySelectorAll("[data-tlid]")].map((row) =>
        row.getAttribute("data-tlid"),
      );
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowDown");

    press({ key: "ArrowDown", altKey: true });
    expect(order()).toEqual(["1", "2", "4", "3", "5"]);
    expect(focusedTlid()).toBe("3");
    expect(messages()).toContain("3 of 4");
    press({ key: "ArrowUp", altKey: true });
    expect(order()).toEqual(["1", "2", "3", "4", "5"]);
    expect(messages()).toContain("2 of 4");
    press({ key: "ArrowUp", altKey: true });
    expect(order()).toEqual(["1", "3", "2", "4", "5"]);
    expect(focusedTlid()).toBe("3");
    expect(messages()).toContain("1 of 4");
    expect(paths()[0]).toBe("queue/move");
  });

  test("A mouse click selects nothing", async () => {
    await ready();
    const row = rowOf(3);
    fireEvent.pointerDown(row);
    act(() => {
      row.focus();
    });

    const passed = [press("Delete"), press("Enter")];

    expect(passed).toEqual([true, true]);
    expect(paths()).toEqual([]);
  });

  test("A song is added without the mouse", async () => {
    await ready();

    press("/");
    fireEvent.change(field(), { target: { value: "mua" } });
    fireEvent.submit(field().form!);
    await act(async () => {
      for (const line of [start(["local"]), found, complete]) {
        server.requests.at(-1)!.send(line);
      }
      await settled();
    });
    press("ArrowDown");
    press("ArrowDown");
    const row = focused();
    expect(row?.textContent).toContain("Title of local:2");
    press("Enter");

    expect(sent()).toEqual([["queue/add", { uri: "local:2", at: "end" }]]);
    const add = within(row as HTMLElement).getByRole("button", {
      name: "Add to end: Title of local:2",
    });
    expect(add.getAttribute("aria-busy")).toBe("true");
    await answer(0, 204);
    expect(add.getAttribute("aria-busy")).toBeNull();
    expect(document.activeElement).toBe(row);
  });

  test("Results play next and now", async () => {
    await ready();
    await searched(everything);
    press("ArrowDown");

    press({ key: "Enter", shiftKey: true });
    await answer(0, 204);
    press({ key: "Enter", ctrlKey: true });
    await answer(1, 204);
    // Else the second press would be taken for a double press.
    forgetAdded();
    press({ key: "Enter", metaKey: true });
    await answer(2, 204);

    expect(sent()).toEqual([
      ["queue/add", { uri: "local:1", at: "next" }],
      ["queue/add", { uri: "local:1", at: "now" }],
      ["queue/add", { uri: "local:1", at: "now" }],
    ]);

    // An artist and an album are only opened.
    press("3");
    press("ArrowDown");
    press({ key: "Enter", shiftKey: true });
    press({ key: "Enter", ctrlKey: true });
    press({ key: "Enter", metaKey: true });
    press("4");
    press("ArrowDown");
    press({ key: "Enter", shiftKey: true });
    press({ key: "Enter", ctrlKey: true });
    expect(paths()).toHaveLength(3);
  });

  test("Down leaves the field for the results", async () => {
    await ready();
    await searched(found);
    act(() => {
      field().focus();
    });

    const passed = press("ArrowDown");

    expect(passed).toBe(false);
    expect(focused()?.textContent).toContain("Title of local:1");
  });

  test("an input method keeps the arrow down in the field", async () => {
    await ready();
    await searched(found);
    act(() => {
      field().focus();
    });

    press({ key: "ArrowDown", isComposing: true });
    press({ key: "ArrowDown", keyCode: 229 });

    expect(document.activeElement).toBe(field());
  });

  test("Enter runs a recent search", async () => {
    await ready();
    await searched();
    fireEvent.click(
      within(dialog()).getByRole("button", { name: "Clear search" }),
    );

    press("ArrowDown");
    press("Enter");

    expect(server.requests.map(({ body }) => body["text"])).toEqual([
      "mua",
      "mua",
    ]);
  });

  test("Digits choose the type", async () => {
    await ready();
    await searched(everything);

    press("3");
    expect(document.activeElement).toBe(results());
    expect(within(dialog()).queryByText("Title of local:1")).toBeNull();
    press("ArrowDown");

    expect(focused()?.textContent).toContain("Muse");
  });

  test("Going back returns to the chosen result", async () => {
    await ready();
    await searched(everything);
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowDown");
    const chosen = focused()!.textContent;
    expect(chosen).toContain("Origin");

    press("Enter");
    await waitFor(() => {
      expect(searchDepth()).toBe(2);
    });
    press("Escape");
    await waitFor(() => {
      expect(searchDepth()).toBe(1);
    });

    expect(focused()?.textContent).toBe(chosen);
  });
});
