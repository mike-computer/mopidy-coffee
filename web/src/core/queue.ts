import type { Entry } from "./store";

export type SplitQueue =
  | { ordered: true; played: Entry[]; current: Entry; next: Entry[] }
  | { ordered: false; entries: Entry[] };

/**
 * The queue around the current entry. Without one in the queue, or in random
 * mode, the order does not tell what was played or comes next.
 */
export function splitQueue(
  queue: Entry[],
  current: Entry | null,
  random: boolean,
): SplitQueue {
  const index = random
    ? -1
    : queue.findIndex(({ tlid }) => tlid === current?.tlid);
  const found = queue[index];
  if (!found) return { ordered: false, entries: queue };
  return {
    ordered: true,
    played: queue.slice(0, index),
    current: found,
    next: queue.slice(index + 1),
  };
}

/** How an entry stands to the current one; `plain` where the order says nothing. */
export type RowState = "played" | "current" | "next" | "plain";

export type QueueGroup = {
  id: "played" | "now" | "next" | "all";
  title: string;
  rows: { entry: Entry; state: RowState }[];
};

/** The groups that every look names, in the queue's order and without empty ones. */
export function groupQueue(
  queue: Entry[],
  current: Entry | null,
  random: boolean,
): QueueGroup[] {
  const split = splitQueue(queue, current, random);
  const marked = (entries: Entry[], state: RowState) =>
    entries.map((entry) => ({ entry, state }));
  const groups: QueueGroup[] = split.ordered
    ? [
        {
          id: "played",
          title: "Played",
          rows: marked(split.played, "played"),
        },
        {
          id: "now",
          title: "Playing now",
          rows: marked([split.current], "current"),
        },
        { id: "next", title: "Next", rows: marked(split.next, "next") },
      ]
    : [
        {
          id: "all",
          title: "In the queue",
          // The current entry is marked also where the order claims nothing.
          rows: split.entries.map((entry) => ({
            entry,
            state: entry.tlid === current?.tlid ? "current" : "plain",
          })),
        },
      ];
  return groups.filter(({ rows }) => rows.length > 0);
}

/**
 * Whether two entries show the same. Every message brings new objects, and
 * Mopidy reuses ids after a restart, so neither identity nor `tlid` tells.
 */
export function sameEntry(a: Entry, b: Entry): boolean {
  // Both were parsed by the same schema, so their fields are in one order.
  return JSON.stringify(a) === JSON.stringify(b);
}
