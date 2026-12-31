import { useMemo } from "react";

import { type Entry, type Move, useAppState } from "./store";

export type SplitQueue =
  | { ordered: true; played: Entry[]; current: Entry | null; next: Entry[] }
  | { ordered: false; entries: Entry[] };

/** The current entry, and without one in the queue the last that was heard. */
export type Place = { current: Entry | null; heard?: number | undefined };

/**
 * The queue around the current entry, or behind the one that was heard last.
 * Without either in the queue, or in random mode, the order does not tell what
 * was played or comes next.
 */
export function splitQueue(
  queue: Entry[],
  { current, heard }: Place,
  random: boolean,
): SplitQueue {
  const indexOf = (id: number | undefined) =>
    random ? -1 : queue.findIndex(({ tlid }) => tlid === id);
  const at = indexOf(current?.tlid);
  const index = at === -1 ? indexOf(heard) : at;
  if (index === -1) return { ordered: false, entries: queue };
  return {
    ordered: true,
    played: queue.slice(0, at === -1 ? index + 1 : index),
    current: queue[at] ?? null,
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
  place: Place,
  random: boolean,
): QueueGroup[] {
  const split = splitQueue(queue, place, random);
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
          rows: marked(split.current ? [split.current] : [], "current"),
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
            state: entry.tlid === place.current?.tlid ? "current" : "plain",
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
  // The first test saves much during a drag, which compares every row per step.
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** The queue with these moves made, one after the other. */
export function applyMoves(queue: Entry[], moves: Move[]): Entry[] {
  return moves.reduce((entries, { tlid, after }) => {
    const moved = entries.find((entry) => entry.tlid === tlid);
    if (!moved) return entries;
    const others = entries.filter((entry) => entry !== moved);
    const behind = others.findIndex((entry) => entry.tlid === after);
    // Behind an entry that is gone, the move says nothing.
    if (after !== null && behind === -1) return entries;
    return others.toSpliced(behind + 1, 0, moved);
  }, queue);
}

/** The queue as the user has arranged it; undefined until the server told it. */
export function useQueue(): Entry[] | undefined {
  const queue = useAppState(({ player }) => player?.queue);
  const moves = useAppState(({ moves }) => moves);
  return useMemo(() => queue && applyMoves(queue, moves), [queue, moves]);
}
