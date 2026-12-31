import { useMemo } from "react";

import type { State } from "../api/messages";
import {
  type AppState,
  type Entry,
  type GroupId,
  type Move,
  store,
  useAppState,
} from "./store";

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

type QueueGroup = {
  id: GroupId;
  title: string;
  rows: { entry: Entry; state: RowState }[];
};

const titles = { playing: "Playing now", paused: "Paused", stopped: "Stopped" };

/** The groups that every look names, in the queue's order and without empty ones. */
function groupQueue(
  queue: Entry[],
  place: Place & { state?: State["playback"]["state"] | undefined },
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
          title: titles[place.state ?? "playing"],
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

/** So many songs of a long group are shown: the last played, the first to come. */
const PLAYED = 1;
const NEXT = 10;

export type ShownGroup = QueueGroup & {
  /** How many songs it has, also those that are not in `rows`. */
  total: number;
  /** Whether songs before or after `rows` are hidden. */
  cut: { before: boolean; after: boolean };
  /** Whether it is long enough for a button that shows all or fewer. */
  long: boolean;
};

/** The part of a group that is shown while it is folded, as for `slice`. */
function foldedPart(
  { id, rows }: QueueGroup,
  held?: number,
): [start: number, end: number] {
  const { length } = rows;
  switch (id) {
    case "played":
      return [Math.max(0, length - PLAYED), length];
    case "now":
      return [0, length];
    case "next":
      return [0, Math.min(NEXT, length)];
    case "all": {
      // The current song first, and as many as fit around it. A song that is
      // being dragged before it stays, or its drag would end.
      const current = rows.findIndex(({ state }) => state === "current");
      const dragged = rows.findIndex(({ entry }) => entry.tlid === held);
      const at = dragged === -1 ? current : Math.min(current, dragged);
      const size = NEXT + 1;
      const start = Math.max(0, Math.min(at, length - size));
      return [start, Math.min(start + size, length)];
    }
  }
}

/**
 * The groups with only the songs that matter now, unless the user wants all of
 * one. Songs are hidden only at the start and at the end of the queue.
 */
function foldGroups(
  groups: QueueGroup[],
  unfolded: GroupId[],
  held?: number,
): ShownGroup[] {
  return groups.map((group) => {
    const total = group.rows.length;
    const [start, end] = foldedPart(group, held);
    // The button takes the room of a song, so it must stand for more than one.
    const long = total - (end - start) > 1;
    const folded = long && !unfolded.includes(group.id);
    return {
      ...group,
      rows: folded ? group.rows.slice(start, end) : group.rows,
      total,
      long,
      cut: { before: folded && start > 0, after: folded && end < total },
    };
  });
}

function setUnfolded(id: GroupId, whole: boolean): void {
  store.setState(({ unfolded }) => ({
    unfolded: [
      ...unfolded.filter((other) => other !== id),
      ...(whole ? [id] : []),
    ],
  }));
}

export function toggleGroup(id: GroupId): void {
  setUnfolded(id, !store.getState().unfolded.includes(id));
}

/** Show the whole group of this entry if the entry is hidden in it. */
export function reveal(tlid: number, { player, moves }: AppState): void {
  if (!player) return;
  const { queue, playback, options } = player;
  const isIn = ({ rows }: QueueGroup) =>
    rows.some(({ entry }) => entry.tlid === tlid);
  const { random } = options;
  const moved = applyMoves(queue, moves, playback, random);
  const groups = groupQueue(moved, playback, random);
  const group = groups.find(isIn);
  if (group && !foldGroups([group], []).some(isIn)) setUnfolded(group.id, true);
}

/*
 * A group that has become short is folded when it is long again, or what was
 * unfolded in the morning would fill the page by the evening.
 */
store.subscribe(({ player, unfolded }, { player: before }) => {
  if (!player || player === before || unfolded.length === 0) return;
  const { queue, playback, options } = player;
  const groups = foldGroups(groupQueue(queue, playback, options.random), []);
  const isLong = (id: GroupId) =>
    groups.some((group) => group.id === id && group.long);
  // Without order there is no telling: the queue and the current song may come
  // one after the other.
  const unordered = groups.some(({ id }) => id === "all");
  const kept = unfolded.filter(
    (id) => isLong(id) || (unordered && id !== "all"),
  );
  if (kept.length < unfolded.length) store.setState({ unfolded: kept });
});

/**
 * Whether two entries show the same. Every message brings new objects, and
 * Mopidy reuses ids after a restart, so neither identity nor `tlid` tells.
 */
export function sameEntry(a: Entry, b: Entry): boolean {
  // Both were parsed by the same schema, so their fields are in one order.
  // The first test saves much during a drag, which compares every row per step.
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The queue with these moves made, one after the other. As on the server, only
 * songs to come are moved, and never before the current one, whatever that is
 * by now.
 */
export function applyMoves(
  queue: Entry[],
  moves: Move[],
  place: Place = { current: null },
  random = false,
): Entry[] {
  return moves.reduce((entries, { tlid, after }) => {
    const split = splitQueue(entries, place, random);
    const waiting = split.ordered ? entries.length - split.next.length : 0;
    const moved = entries.find((entry) => entry.tlid === tlid);
    if (!moved || entries.indexOf(moved) < waiting) return entries;
    const others = entries.filter((entry) => entry !== moved);
    const behind = others.findIndex((entry) => entry.tlid === after);
    // Behind an entry that is gone, the move says nothing.
    if (after !== null && behind === -1) return entries;
    return others.toSpliced(Math.max(behind + 1, waiting), 0, moved);
  }, queue);
}

/** The queue as the user has arranged it; undefined until the server told it. */
export function useQueue(): Entry[] | undefined {
  const queue = useAppState(({ player }) => player?.queue);
  const moves = useAppState(({ moves }) => moves);
  const current = useAppState(({ player }) => player?.playback.current) ?? null;
  const heard = useAppState(({ player }) => player?.playback.heard);
  const random = useAppState(({ player }) => player?.options.random) ?? false;
  return useMemo(
    () => queue && applyMoves(queue, moves, { current, heard }, random),
    [queue, moves, current, heard, random],
  );
}

/** The queue in the groups that a template shows; undefined as for `useQueue`. */
export function useShownGroups(): ShownGroup[] | undefined {
  const queue = useQueue();
  const current = useAppState(({ player }) => player?.playback.current) ?? null;
  const heard = useAppState(({ player }) => player?.playback.heard);
  const random = useAppState(({ player }) => player?.options.random) ?? false;
  const state = useAppState(({ player }) => player?.playback.state);
  const unfolded = useAppState((app) => app.unfolded);
  const held = useAppState(
    ({ moves }) => moves.find(({ state }) => state === "held")?.tlid,
  );
  return useMemo(
    () =>
      queue &&
      foldGroups(
        groupQueue(queue, { current, heard, state }, random),
        unfolded,
        held,
      ),
    [queue, current, heard, state, random, unfolded, held],
  );
}
