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

/**
 * Whether two entries show the same. Every message brings new objects, and
 * Mopidy reuses ids after a restart, so neither identity nor `tlid` tells.
 */
export function sameEntry(a: Entry, b: Entry): boolean {
  // Both were parsed by the same schema, so their fields are in one order.
  return JSON.stringify(a) === JSON.stringify(b);
}
