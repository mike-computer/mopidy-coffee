/** What every look offers to change the queue; the behaviour is tested in `core`. */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { State } from "../api/messages";
import { applyMessage, type Entry } from "../core/store";
import { findAxeViolations } from "../test/axe";
import { describeTemplates } from "../test/contract";
import { entry, snapshot, state } from "../test/messages";

/** Requests wait until the test answers them. */
let requests: {
  path: string;
  body: unknown;
  answer: (status?: number) => Promise<void>;
}[] = [];

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    (url: URL, init: RequestInit) =>
      new Promise<Response>((resolve) => {
        requests.push({
          path: url.pathname.replace("/api/", ""),
          body: JSON.parse(init.body as string),
          answer: async (status = 204) => {
            await act(async () => {
              resolve(
                status === 200
                  ? Response.json({ undo: "a-step" })
                  : new Response(null, { status }),
              );
              await Promise.resolve();
            });
          },
        });
      }),
  );
});

afterEach(async () => {
  // A move that waits is sent when the one before it is answered.
  for (let index = 0; index < requests.length; index++) {
    await requests[index]!.answer();
  }
  requests = [];
  document.documentElement.dataset["jumps"] = "now next";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const sent = () => requests.map(({ path, body }) => [path, body]);

const queue = ["a", "b", "c", "d", "e", "f"].map((title, index) =>
  entry(index + 1, { title, lengthMs: 300_000 }),
);

function serve(
  entries: Entry[],
  current: Entry | null = entries[0] ?? null,
  options: Partial<State["options"]> = {},
  playback: Partial<State["playback"]> = {},
): void {
  act(() => {
    applyMessage(
      structuredClone(
        snapshot({
          state: state({
            playback: {
              state: "paused",
              current,
              positionMs: 0,
              streamTitle: null,
              ...playback,
            },
            options: { ...state().options, ...options },
            queue: entries,
          }),
        }),
      ),
    );
  });
}

const button = (name: string) => screen.getByRole("button", { name });
const find = (name: string) => screen.queryByRole("button", { name });
const press = (name: string) => {
  act(() => {
    button(name).focus();
  });
  fireEvent.click(button(name));
};
const disabled = (name: string) =>
  button(name).getAttribute("aria-disabled") === "true";

const rows = (container: Element) => [
  ...container.querySelectorAll<HTMLElement>("[data-tlid]"),
];
/** The songs in the order in which the page shows them. */
const order = (container: Element) =>
  rows(container).map((row) => queue[Number(row.dataset.tlid) - 1]!.title);

describeTemplates("the queue can be changed", (show) => {
  test("each entry can be played and removed", async () => {
    const { container } = await show();
    serve(queue.slice(0, 4), queue[1]);

    press("Play d");
    press("Remove d");

    expect(sent()).toEqual([
      ["queue/play", { tlid: 4 }],
      ["queue/remove", { tlid: 4 }],
    ]);
    expect(find("Remove b")).not.toBeNull();
    expect(find("Play b")).toBeNull();
    expect(await findAxeViolations(container)).toEqual([]);
  });

  test("impatient presses change the queue once", async () => {
    await show();
    serve(queue);

    press("Remove c");
    press("Remove c");

    expect(requests).toHaveLength(1);
    expect(button("Remove c").getAttribute("aria-busy")).toBe("true");
  });

  test.each([
    ["the queue is empty", [], {}],
    ["it has only the current song", queue.slice(0, 1), {}],
  ])(
    "shuffle and clear are offered when they can do something: %s",
    async (_, entries, options) => {
      const { container } = await show();
      serve(entries, entries[0] ?? null, options);

      press("Shuffle");
      press("Clear");

      expect([disabled("Shuffle"), disabled("Clear")]).toEqual([true, true]);
      expect(sent()).toEqual([]);
      expect(await findAxeViolations(container)).toEqual([]);
    },
  );

  test("shuffle is unavailable in random mode and with one song to come", async () => {
    await show();
    serve(queue, queue[0], { random: true });
    expect([disabled("Shuffle"), disabled("Clear")]).toEqual([true, false]);

    serve(queue.slice(0, 2));
    expect([disabled("Shuffle"), disabled("Clear")]).toEqual([true, false]);

    serve(queue.slice(0, 3));
    press("Shuffle");
    press("Clear");
    expect(sent()).toEqual([
      ["queue/shuffle", {}],
      ["queue/clear", {}],
    ]);
  });

  test("the mode buttons follow the player", async () => {
    await show();
    serve(queue, queue[0], { repeat: true });
    for (const name of ["Single", "Consume"]) {
      expect(button(name).getAttribute("aria-pressed")).toBe("false");
    }

    press("Repeat");

    expect(sent()).toEqual([["options", { repeat: false }]]);
    expect(button("Repeat").getAttribute("aria-pressed")).toBe("true");
    serve(queue);
    expect(button("Repeat").getAttribute("aria-pressed")).toBe("false");
  });

  test("random mode can only be switched off", async () => {
    const { container } = await show();
    serve(queue);
    expect(find("Random")).toBeNull();

    // By another client.
    serve(queue, queue[0], { random: true });
    expect(button("Random").getAttribute("aria-pressed")).toBe("true");
    expect(await findAxeViolations(container)).toEqual([]);
    press("Random");
    expect(sent()).toEqual([["options", { random: false }]]);

    serve(queue);
    expect(find("Random")).toBeNull();
    expect(document.activeElement?.hasAttribute("data-queue-heading")).toBe(
      true,
    );
  });

  test("a song to come has no play button where play now is switched off", async () => {
    document.documentElement.dataset["jumps"] = "next";
    const { container } = await show();
    for (const state of ["playing", "paused"] as const) {
      serve(queue.slice(0, 4), queue[1], {}, { state });
      expect(find("Play c")).toBeNull();
      expect(find("Add to queue again: a")).not.toBeNull();
      expect(find("Remove c")).not.toBeNull();
    }
    expect(await findAxeViolations(container)).toEqual([]);

    // Down picks the current song first.
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect((document.activeElement as HTMLElement).dataset.tlid).toBe("3");
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(sent()).toEqual([]);

    // Nobody's song is cut off now.
    serve(queue.slice(0, 4), queue[1], {}, { state: "stopped" });
    expect(find("Play c")).not.toBeNull();
    serve(queue.slice(0, 4), null);
    press("Play c");
    expect(sent()).toEqual([["queue/play", { tlid: 3 }]]);
  });

  test.each(["Play c", "Move c"])(
    "a control that goes gives the focus to its song: %s",
    async (name) => {
      document.documentElement.dataset["jumps"] = "next";
      const { container } = await show();
      const songs = queue.slice(0, 4);
      serve(songs, songs[1], {}, { state: "stopped" });
      press(name);
      const row = rows(container)[2]!;
      expect(row.contains(document.activeElement)).toBe(true);

      // The song starts.
      serve(songs, songs[2], {}, { state: "playing" });
      expect(document.activeElement).toBe(row);

      // Its move buttons do not come back by themselves.
      serve(songs, songs[1], {}, { state: "stopped" });
      expect(find("Move c")).not.toBeNull();
    },
  );

  test("a failed change of the queue is explained", async () => {
    const { container } = await show();
    serve(queue);
    press("Remove c");

    await requests[0]!.answer(502);

    expect(order(container)).toContain("c");
    expect(screen.getByText("That did not work. Try again.")).toBeTruthy();
    expect(find("Undo")).toBeNull();
  });

  test("removing with the keyboard keeps the place", async () => {
    await show();
    serve(queue);
    act(() => {
      button("Remove f").focus();
    });
    serve(queue.slice(0, 5));
    expect(document.activeElement).toBe(button("Remove e"));

    act(() => {
      button("Remove c").focus();
    });
    serve(queue.slice(0, 5).filter(({ title }) => title !== "c"));
    expect(document.activeElement).toBe(button("Remove d"));

    serve([]);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Queue", hidden: true }),
    );
  });

  test("the move buttons move a song", async () => {
    const { container } = await show();
    serve(queue);
    press("Move d");
    const said = () =>
      within(
        rows(container).find((row) => row.dataset.tlid === "4")!,
      ).getByRole("status").textContent;
    const shown = () => order(container).join(" ");

    press("Move d earlier");
    expect([shown(), said()]).toEqual(["a b d c e f", "2 of 5"]);
    press("Move d later");
    expect([shown(), said()]).toEqual(["a b c d e f", "3 of 5"]);
    press("Move d to the front");
    expect([shown(), said()]).toEqual(["a d b c e f", "1 of 5"]);
    expect(await findAxeViolations(container)).toEqual([]);
    expect(sent()).toEqual([["queue/move", { tlid: 4, after: 2 }]]);

    press("Done moving d");
    expect(document.activeElement).toBe(button("Move d"));
  });

  test("played songs cannot be moved", async () => {
    await show();
    const movable = () =>
      queue.filter(({ title }) => find(`Move ${title}`)).map((e) => e.title);
    serve(queue.slice(0, 4), queue[1]);
    expect(movable()).toEqual(["c", "d"]);

    serve(queue.slice(0, 4), queue[1], { random: true });
    expect(movable()).toEqual(["a", "c", "d"]);
  });

  test("songs to come show how long they wait", async () => {
    const { container } = await show();
    const entries = [
      entry(1, { title: "a" }),
      entry(2, { title: "b", lengthMs: 240_000 }),
      entry(3, { title: "c", lengthMs: 300_000 }),
      entry(4, { title: "d", lengthMs: 300_000 }),
      entry(5, { title: "e" }),
    ];
    serve(entries, entries[1], {}, { state: "playing", positionMs: 60_000 });

    expect(
      rows(container).map(
        (row) => within(row).queryByText(/^in \d/)?.textContent ?? null,
      ),
    ).toEqual([null, null, "in 3 min", "in 8 min", "in 13 min"]);
    expect(await findAxeViolations(container)).toEqual([]);
  });

  test.each([
    ["Song removed", ["Remove c"]],
    ["Queue cleared", ["Clear"]],
    ["Song moved", ["Move d", "Move d earlier"]],
    ["Songs shuffled", ["Shuffle"]],
  ])("an offer says what can be undone: %s", async (said, presses) => {
    await show();
    serve(queue);
    for (const name of presses) press(name);

    await requests[0]!.answer(200);

    expect(screen.getByText(said)).toBeTruthy();
    expect(button("Undo")).toBeTruthy();
  });

  test("the queue is accessible while a command is pending and offered to be undone", async () => {
    const { container } = await show();
    serve(queue);
    press("Remove c");
    expect(await findAxeViolations(container)).toEqual([]);

    await requests[0]!.answer(200);

    expect(button("Undo")).toBeTruthy();
    expect(await findAxeViolations(container)).toEqual([]);
  });
});
