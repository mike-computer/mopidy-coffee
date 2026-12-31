import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { dropHeldMove, setMove } from "../core/queue-actions";
import { applyMessage, type Entry, store } from "../core/store";
import { findAxeViolations } from "../test/axe";
import { describeTemplates } from "../test/contract";
import { entry, snapshot, state } from "../test/messages";

/** A queue and a current track, as new objects, as from a message. */
function live(
  queue: Entry[],
  current: Entry | null,
  {
    random = false,
    playing = false,
    heard,
  }: { random?: boolean; playing?: boolean; heard?: number } = {},
): void {
  const message = snapshot({
    state: state({
      playback: {
        state: playing ? "playing" : current ? "paused" : "stopped",
        current,
        ...(heard !== undefined && { heard }),
        positionMs: 0,
        streamTitle: null,
      },
      options: { repeat: false, random, single: false, consume: false },
      queue,
    }),
  });
  act(() => {
    applyMessage(JSON.parse(JSON.stringify(message)) as typeof message);
  });
}

const songs = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    entry(i + 1, { title: `Track ${String(i + 1)}` }),
  );

const rows = (container: Element) => [
  ...container.querySelectorAll<HTMLElement>("[data-tlid]"),
];

/** The button of an entry that opens the song's details. */
const details = (row: Element) =>
  row.querySelector<HTMLElement>("[data-details]")!;

/** The heading that the entry stands below. */
function groupOf(row: Element): string {
  let node: Element | null = row;
  while (node && !node.querySelector(":scope > h3")) {
    node = node.previousElementSibling;
  }
  return node?.querySelector("h3")?.textContent ?? "";
}

/** What the queue says of each entry: its group and how it is marked. */
function listed(container: Element) {
  return rows(container).map((row) => ({
    tlid: Number(row.dataset.tlid),
    group: groupOf(row),
    current: row.getAttribute("aria-current") === "true",
    played:
      within(row).queryByText("Played", { selector: ".sr-only" }) !== null,
  }));
}

/** The entries that something in the page changed while `change` ran. */
async function changedEntries(
  container: Element,
  change: () => void,
): Promise<Set<string>> {
  const changed = new Set<string>();
  const note = (node: Node) => {
    const element = node instanceof Element ? node : node.parentElement;
    const inside = element?.closest("[data-tlid]");
    const all = inside
      ? [inside]
      : [...(element?.querySelectorAll("[data-tlid]") ?? [])];
    for (const row of all) changed.add(row.getAttribute("data-tlid")!);
  };
  const record = (records: MutationRecord[]) => {
    for (const { type, target, addedNodes, removedNodes } of records) {
      if (type !== "childList") note(target);
      else {
        addedNodes.forEach(note);
        removedNodes.forEach(note);
        if (
          target instanceof Element &&
          target.closest("[data-tlid]") !== null
        ) {
          note(target);
        }
      }
    }
  };
  const observer = new MutationObserver(record);
  observer.observe(container, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  change();
  await act(() => Promise.resolve());
  record(observer.takeRecords());
  observer.disconnect();
  return changed;
}

afterEach(() => {
  vi.useRealTimers();
});

describeTemplates("the queue is shown in order", (show) => {
  test("A song added to a finished queue is the only one to come", async () => {
    const { container } = await show();
    live(songs(2), null, { heard: 2 });
    expect(listed(container).map(({ group }) => group)).toEqual([
      "Played",
      "Played",
    ]);

    live(songs(3), null, { heard: 2 });

    expect(listed(container)).toEqual([
      { tlid: 1, group: "Played", current: false, played: true },
      { tlid: 2, group: "Played", current: false, played: true },
      { tlid: 3, group: "Next", current: false, played: false },
    ]);
  });

  test("a paused song is not called playing", async () => {
    const { container } = await show();
    const queue = songs(2);

    live(queue, queue[0]!);
    expect(groupOf(rows(container)[0]!)).toBe("Paused");
    live(queue, queue[0]!, { playing: true });
    expect(groupOf(rows(container)[0]!)).toBe("Playing now");
  });

  test("after the last song the page says that play begins anew", async () => {
    const { container } = await show();
    live(songs(2), null, { heard: 2 });

    expect(screen.getByText("All songs were played")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play all again" })).toBeTruthy();
    expect(await findAxeViolations(container)).toEqual([]);

    // One is left.
    live(songs(3), null, { heard: 2 });
    expect(screen.getByText("Nothing is playing")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  test("the queue shows what was played and what comes next", async () => {
    const { container } = await show();
    const queue = songs(4);
    live(queue, queue[1]!, { playing: true });

    expect(listed(container)).toEqual([
      { tlid: 1, group: "Played", current: false, played: true },
      { tlid: 2, group: "Playing now", current: true, played: false },
      { tlid: 3, group: "Next", current: false, played: false },
      { tlid: 4, group: "Next", current: false, played: false },
    ]);
    const first = within(rows(container)[0]!);
    expect(first.getByText("Track 1")).toBeTruthy();
    expect(first.getByText("Someone")).toBeTruthy();
    expect(first.getByText("3:33")).toBeTruthy();
    expect(await findAxeViolations(container)).toEqual([]);
  });

  test("the same track can be queued several times", async () => {
    const { container } = await show();
    const queue = [1, 2, 3].map((tlid) =>
      entry(tlid, { uri: "fake:same", title: "Again" }),
    );
    live(queue, queue[1]!);

    expect(listed(container).map(({ current }) => current)).toEqual([
      false,
      true,
      false,
    ]);
  });

  test("a current track that has left the queue", async () => {
    const { container } = await show();
    live(songs(3), entry(9, { title: "Gone Song" }));

    expect(listed(container)).toEqual(
      [1, 2, 3].map((tlid) => ({
        tlid,
        group: "In the queue",
        current: false,
        played: false,
      })),
    );
    expect(screen.getByRole("heading", { name: "Gone Song" })).toBeTruthy();
  });

  test("random mode claims no order", async () => {
    const { container } = await show();
    const queue = songs(4);
    live(queue, queue[1]!, { random: true });

    expect(listed(container)).toEqual(
      [1, 2, 3, 4].map((tlid) => ({
        tlid,
        group: "In the queue",
        current: tlid === 2,
        played: false,
      })),
    );
    expect(screen.queryByText("Played")).toBeNull();
    expect(screen.queryByText("Next")).toBeNull();
  });

  test("in random mode, a song above the current one is moved", async () => {
    const { container } = await show();
    const queue = songs(4);
    live(queue, queue[1]!, { random: true });

    act(() => {
      setMove(1, 3, true);
    });

    expect(listed(container).map(({ tlid }) => tlid)).toEqual([2, 3, 1, 4]);
    act(dropHeldMove);
  });

  test("a restarted Mopidy reuses queue ids", async () => {
    const { container } = await show();
    live([entry(1, { title: "Before", artists: ["Old"] })], null);
    live(
      [entry(1, { title: "After", artists: ["New"], lengthMs: 61_000 })],
      null,
    );

    const row = within(rows(container)[0]!);
    expect(row.getByText("After")).toBeTruthy();
    expect(row.getByText("New")).toBeTruthy();
    expect(row.getByText("1:01")).toBeTruthy();
    expect(row.queryByText("Before")).toBeNull();
  });

  test("an empty queue is explained", async () => {
    const { container } = await show();
    live([], null);

    expect(screen.getByText("The queue is empty")).toBeTruthy();
    expect(rows(container)).toHaveLength(0);
  });

  test("tapping a queue entry shows its details", async () => {
    const { container } = await show();
    live(songs(3), null);

    fireEvent.click(details(rows(container)[2]!));

    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Track 3")).toBeTruthy();
    expect(dialog.queryByText("fake:3")).toBeNull();
  });
});

/** One part of the state, as the server sends a change. */
function update(part: object): void {
  act(() => {
    applyMessage({ type: "update", ...structuredClone(part) });
  });
}

describeTemplates("the queue changes in two steps", (show) => {
  test("the queue and the playback change in two steps", async () => {
    const { container } = await show();
    const queue = songs(5);
    live(queue, queue[0]!);
    const kept = rows(container).slice(1);
    const focused = details(kept[2]!);
    focused.focus();

    // Consume mode: the new queue first, without the track that still plays.
    update({ queue: queue.slice(1) });
    update({
      playback: {
        state: "paused",
        current: queue[1]!,
        positionMs: 0,
        streamTitle: null,
      },
    });

    const after = rows(container);
    expect(after).toHaveLength(4);
    after.forEach((row, i) => {
      expect(row).toBe(kept[i]);
    });
    expect(document.activeElement).toBe(focused);
    expect(listed(container).map(({ group }) => group)).toEqual([
      "Paused",
      "Next",
      "Next",
      "Next",
    ]);
    expect(await findAxeViolations(container)).toEqual([]);
  });
});

describeTemplates("the focus returns from the song details", (show) => {
  /** Open the details of an entry, as with the keyboard. */
  function open(row: HTMLElement): void {
    const button = details(row);
    button.focus();
    fireEvent.click(button);
  }
  const close = () => {
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
  };
  const heading = () =>
    screen.getByRole("heading", { name: "Queue", hidden: true });

  test("the entry has gone while its details were open", async () => {
    const { container } = await show();
    const queue = songs(3);
    live(queue, queue[0]!);
    open(rows(container)[1]!);

    live([queue[0]!, queue[2]!], queue[0]!);
    close();

    expect(document.activeElement).toBe(heading());
  });

  test("the entry was drawn again while its details were open", async () => {
    const { container } = await show();
    const queue = songs(3);
    live(queue, queue[0]!);
    open(rows(container)[1]!);

    live([], null);
    live(queue, queue[0]!);
    close();

    expect(document.activeElement).toBe(details(rows(container)[1]!));
  });
});

describeTemplates("the connection status is always visible", (show) => {
  test("a lost connection keeps the last track and queue", async () => {
    const { container } = await show();
    const queue = songs(3);
    live(queue, queue[0]!);

    act(() => {
      store.setState({ connection: "reconnecting" });
    });

    expect(screen.getByRole("status").textContent).toBe("Reconnecting…");
    expect(screen.getByRole("heading", { name: "Track 1" })).toBeTruthy();
    expect(rows(container)).toHaveLength(3);
  });
});

/*
 * Which entries change does not depend on the length, and a slow machine needs
 * seconds for 1,000 rows in jsdom. Those are checked in `web/layout`.
 */
const LONG = 200;

/** Every song is shown, as after both buttons were pressed. */
const unfold = () => {
  act(() => {
    store.setState({ unfolded: ["played", "next"] });
  });
};

describeTemplates("long queues stay fast", (show) => {
  test("a new track updates only the entries that changed", async () => {
    const { container } = await show();
    const queue = songs(LONG);
    live(queue, queue[100]!);
    unfold();

    const changed = await changedEntries(container, () => {
      live(queue, queue[101]!);
    });

    expect([...changed].sort()).toEqual(["101", "102"]);
  });

  test("the passing time does not touch the queue", async () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "performance"],
    });
    const { container } = await show();
    const queue = songs(LONG);
    live(queue, queue[0]!, { playing: true });
    unfold();

    const changed = await changedEntries(container, () => {
      act(() => {
        vi.advanceTimersByTime(5_000);
      });
    });

    // Only there: a search of the whole page reads every row.
    const progress = container.querySelector<HTMLElement>(
      '[data-slot="progress"]',
    )!;
    expect(within(progress).getByText("0:05")).toBeTruthy();
    expect(rows(container)).toHaveLength(LONG);
    expect([...changed].filter((tlid) => tlid !== "1")).toEqual([]);
  });

  test("after a minute only the waiting times have changed", async () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "performance"],
    });
    const { container } = await show();
    const queue = songs(20);
    live(queue, queue[0]!, { playing: true });
    /** The entries as text, without their waiting times. */
    const texts = () =>
      rows(container)
        .slice(1)
        .map((row) => row.textContent.replace(/in \d+ (min|h)/, "in ?"));
    const before = texts();
    const waited = () => rows(container)[2]!.textContent;
    expect(waited()).toContain("in 7 min");

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(waited()).toContain("in 6 min");
    expect(texts()).toEqual(before);
  });
});
