import { expect, test } from "vitest";

import { entry } from "../test/messages";
import { applyMoves, sameEntry, splitQueue } from "./queue";
import type { Entry } from "./store";

const [a, b, c, d] = [entry(1), entry(2), entry(3), entry(4)];
const queue = [a, b, c, d];

test("a queue is split at the current entry", () => {
  expect(splitQueue(queue, b, false)).toEqual({
    ordered: true,
    played: [a],
    current: b,
    next: [c, d],
  });
});

test("only the current one of repeated tracks is current", () => {
  const repeated = [1, 2, 3].map((tlid) => entry(tlid, { uri: "fake:same" }));
  const split = splitQueue(repeated, repeated[1] ?? null, false);

  expect(split).toMatchObject({
    played: [{ tlid: 1 }],
    current: { tlid: 2 },
    next: [{ tlid: 3 }],
  });
});

test.each([
  ["nothing is current", queue, null, false],
  ["the current track has left the queue", queue, entry(9), false],
  ["random mode is on", queue, b, true],
])("no order is claimed when %s", (_, entries, current, random) => {
  expect(splitQueue(entries, current, random)).toEqual({
    ordered: false,
    entries,
  });
});

const changes: Partial<Entry>[] = [
  { tlid: 9 },
  { uri: "fake:other" },
  { title: "Other" },
  { artists: ["Other"] },
  { artists: ["Someone", "Other"] },
  { album: "Other" },
  { lengthMs: null },
];

test.each(changes)("an entry with another %o is not the same", (change) => {
  expect(sameEntry(a, { ...a, ...change })).toBe(false);
});

test("an entry from a later message is the same", () => {
  expect(sameEntry(a, { ...a, artists: [...a.artists] })).toBe(true);
});

test("a move behind an entry that is gone moves nothing", () => {
  const queue = [entry(1), entry(2), entry(3)];

  const moved = applyMoves(queue, [{ tlid: 3, after: 9, state: "sent" }]);

  expect(moved.map(({ tlid }) => tlid)).toEqual([1, 2, 3]);
});
