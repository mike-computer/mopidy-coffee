import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { applyMessage, type Entry, store } from "../core/store";
import { findAxeViolations } from "../test/axe";
import { describeTemplates } from "../test/contract";
import { entry, snapshot, state } from "../test/messages";

/** A queue and a current track, as new objects, as from a message. */
function live(
  queue: Entry[],
  current: Entry | null,
  { random = false, playing = false } = {},
): void {
  const message = snapshot({
    state: state({
      playback: {
        state: playing ? "playing" : "paused",
        current,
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

/** What the queue says of each entry: its group and how it is marked. */
function listed(container: Element) {
  return rows(container).map((row) => ({
    tlid: Number(row.dataset.tlid),
    group:
      row.closest("[aria-labelledby]:not(li)")?.querySelector("h3")
        ?.textContent ?? "",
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

const describeTemplatesOfQueue = (
  ...[name, body]: Parameters<typeof describeTemplates>
) => {
  describeTemplates(name, body, ["pour"]);
};

describeTemplatesOfQueue("the queue is shown in order", (show) => {
  test("the queue shows what was played and what comes next", async () => {
    const { container } = await show();
    const queue = songs(4);
    live(queue, queue[1]!);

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

    fireEvent.click(within(rows(container)[2]!).getByRole("button"));

    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Track 3")).toBeTruthy();
    expect(dialog.getByText("fake:3")).toBeTruthy();
  });
});

describeTemplatesOfQueue("the connection status is always visible", (show) => {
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

describeTemplatesOfQueue("long queues stay fast", (show) => {
  test("a new track updates only the entries that changed", async () => {
    const { container } = await show();
    const queue = songs(1000);
    live(queue, queue[500]!);

    const changed = await changedEntries(container, () => {
      live(queue, queue[501]!);
    });

    expect([...changed].sort()).toEqual(["501", "502"]);
  });

  test("the passing time does not touch the queue", async () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "performance"],
    });
    const { container } = await show();
    const queue = songs(1000);
    live(queue, queue[0]!, { playing: true });

    const changed = await changedEntries(container, () => {
      act(() => {
        vi.advanceTimersByTime(5_000);
      });
    });

    expect(screen.getByText("0:05")).toBeTruthy();
    expect(rows(container)).toHaveLength(1000);
    expect([...changed].filter((tlid) => tlid !== "1")).toEqual([]);
  });
});
