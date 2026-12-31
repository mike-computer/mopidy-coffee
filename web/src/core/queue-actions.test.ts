import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { entry, snapshot, state } from "../test/messages";
import { applyMoves } from "./queue";
import {
  clear,
  dropHeldMove,
  moveOnto,
  playEntry,
  removeEntry,
  setMove,
  shuffle,
  stepMove,
  toggleMode,
  useMode,
  useQueueTools,
} from "./queue-actions";
import { applyMessage, type Entry, store } from "./store";
import { undo } from "./undo";

type Request = {
  path: string;
  body: Record<string, unknown>;
  answer: (status?: number) => Promise<void>;
};

/** What was sent, each answered when the test decides. */
let sent: Request[] = [];
let steps = 0;

beforeEach(() => {
  vi.useFakeTimers();
  store.setState(store.getInitialState(), true);
  sent = [];
  steps = 0;
  vi.stubGlobal(
    "fetch",
    (url: URL, init: RequestInit) =>
      new Promise<Response>((resolve) => {
        sent.push({
          path: url.pathname.replace("/api/", ""),
          body: JSON.parse(init.body as string) as Record<string, unknown>,
          answer: async (status = 200) => {
            resolve(
              status === 200
                ? Response.json({ undo: `step-${String(++steps)}` })
                : new Response(null, { status }),
            );
            await vi.advanceTimersByTimeAsync(0);
          },
        });
      }),
  );
});

afterEach(async () => {
  // Nothing stays under way for the next test.
  for (let index = 0; index < sent.length; index++) {
    await sent[index]!.answer(204);
  }
  await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const [a, b, c, d, e, f] = [1, 2, 3, 4, 5, 6].map((tlid) => entry(tlid)) as [
  Entry,
  Entry,
  Entry,
  Entry,
  Entry,
  Entry,
];

/** The server has this queue, and plays `current`. */
function serve(queue: Entry[], current: Entry | null = a) {
  applyMessage(
    snapshot({
      state: state({
        playback: {
          state: current ? "playing" : "stopped",
          current,
          positionMs: 0,
          streamTitle: null,
        },
        queue,
      }),
    }),
  );
}

/** The `tlid`s in the order in which the page shows them. */
function shown(): number[] {
  const { player, moves } = store.getState();
  const { queue, playback } = player!;
  return applyMoves(queue, moves, playback).map(({ tlid }) => tlid);
}

const bodies = () => sent.map(({ body }) => body);

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

test("quick presses end in the last place", async () => {
  serve([a, b, c, d, e, f]);
  stepMove(e.tlid, -1);
  stepMove(e.tlid, -1);
  stepMove(e.tlid, -1);

  expect(shown()).toEqual([1, 5, 2, 3, 4, 6]);
  expect(bodies()).toEqual([{ tlid: 5, after: 3 }]);

  await sent[0]!.answer();
  expect(bodies()).toEqual([
    { tlid: 5, after: 3 },
    { tlid: 5, after: 1 },
  ]);
  await sent[1]!.answer();

  // One step: the first one knows where the song was.
  void undo();
  expect(bodies().at(-1)).toEqual({ undo: "step-1" });
  await sent[2]!.answer(204);
  expect(store.getState().steps).toEqual([]);
});

test("a song that is dragged to the front stays in front of the others", async () => {
  const queue = [a, b, c, d, e, f];
  serve(queue);
  moveOnto(e.tlid, b.tlid);
  expect(shown()).toEqual([1, 5, 2, 3, 4, 6]);

  // The next song starts under the finger.
  serve(queue, b);
  expect(shown()).toEqual([1, 2, 5, 3, 4, 6]);
  moveOnto(e.tlid, c.tlid);
  expect(shown()).toEqual([1, 2, 3, 5, 4, 6]);

  // And with the buttons, before the server has answered.
  dropHeldMove();
  stepMove(e.tlid, "first");
  expect(bodies()).toEqual([{ tlid: 5, after: 2 }]);
  serve(queue, c);
  expect(shown()).toEqual([1, 2, 3, 5, 4, 6]);
  await sent[0]!.answer();
});

test("a dragged song that starts to play is not moved", () => {
  const queue = [a, b, c, d];
  serve(queue);
  moveOnto(b.tlid, d.tlid);
  expect(shown()).toEqual([1, 3, 4, 2]);

  serve(queue, b);

  expect(shown()).toEqual([1, 2, 3, 4]);
  setMove(b.tlid, d.tlid, false); // Let go.
  expect(bodies()).toEqual([]);
  expect(store.getState().moves).toEqual([]);
});

test("a failed move puts the song back", async () => {
  serve([a, b, c, d]);
  setMove(d.tlid, a.tlid, false);
  expect(shown()).toEqual([1, 4, 2, 3]);

  await sent[0]!.answer(500);

  expect(shown()).toEqual([1, 2, 3, 4]);
  expect(store.getState().commands["move-4"]).toEqual({
    status: "failed",
    reason: "failed",
  });
});

test("two songs moved while the first command is pending are both sent", async () => {
  serve([a, b, c, d, e]);
  setMove(b.tlid, e.tlid, false);
  setMove(c.tlid, a.tlid, false);
  setMove(d.tlid, c.tlid, false);

  expect(shown()).toEqual([1, 3, 4, 5, 2]);
  expect(sent).toHaveLength(1);

  await sent[0]!.answer(500);
  // Only b goes back.
  expect(shown()).toEqual([1, 3, 4, 2, 5]);
  expect(bodies()).toEqual([
    { tlid: 2, after: 5 },
    { tlid: 3, after: 1 },
  ]);
  await sent[1]!.answer();
  expect(bodies().at(-1)).toEqual({ tlid: 4, after: 3 });
});

test("a song stays where it was dropped when another one is moved again", async () => {
  serve([a, b, c, d, e, f]);
  setMove(f.tlid, a.tlid, false); // Pending while the others are made.
  setMove(d.tlid, b.tlid, false);
  setMove(e.tlid, d.tlid, false);
  setMove(d.tlid, c.tlid, false);
  const dropped = [1, 6, 2, 5, 3, 4];
  expect(shown()).toEqual(dropped);

  for (let index = 0; index < 4; index++) await sent[index]!.answer();

  expect(bodies()).toEqual([
    { tlid: 6, after: 1 },
    { tlid: 4, after: 2 },
    { tlid: 5, after: 4 },
    { tlid: 4, after: 3 },
  ]);
  expect(shown()).toEqual(dropped);
});

test("an undo right after a move shows the old place as soon as the server does", async () => {
  serve([a, b, c, d]);
  setMove(d.tlid, a.tlid, false);
  await sent[0]!.answer();
  serve([a, d, b, c]);

  void undo();
  serve([a, b, c, d]);

  expect(shown()).toEqual([1, 2, 3, 4]);
});

test.each([
  ["with a current song", b, [a, b, c, d], { tlid: 4, after: 2 }],
  ["without one", null, [a, b, c, d], { tlid: 4, after: null }],
])("the first place %s", (_, current, queue, body) => {
  serve(queue, current);

  stepMove(d.tlid, "first");

  expect(bodies()).toEqual([body]);
});

test("a move is still shown 0.9 s after the answer and gone after 1.1 s", async () => {
  serve([a, b, c, d]);
  setMove(d.tlid, a.tlid, false);
  await sent[0]!.answer();

  await pass(900);
  expect(shown()).toEqual([1, 4, 2, 3]);
  await pass(200);
  expect(shown()).toEqual([1, 2, 3, 4]);
});

test("a held move is shown but not sent, and can be dropped", () => {
  serve([a, b, c, d]);
  setMove(d.tlid, a.tlid, true);
  setMove(d.tlid, b.tlid, true);
  expect(shown()).toEqual([1, 2, 4, 3]);

  dropHeldMove();

  expect(shown()).toEqual([1, 2, 3, 4]);
  expect(sent).toEqual([]);
});

test("a move that waits survives a drag of the same song that is cancelled", async () => {
  serve([a, b, c, d]);
  setMove(c.tlid, a.tlid, false);
  setMove(d.tlid, a.tlid, false);
  setMove(d.tlid, c.tlid, true);
  dropHeldMove();

  await sent[0]!.answer();

  expect(bodies().at(-1)).toEqual({ tlid: 4, after: 1 });
});

test("a move that changes nothing on screen is not made", () => {
  serve([a, b, c, d], b);

  stepMove(c.tlid, -1);
  stepMove(c.tlid, "first");
  stepMove(d.tlid, 1);
  stepMove(a.tlid, 1);

  expect(sent).toEqual([]);
});

test("a command for an entry is not sent twice while pending", () => {
  serve([a, b]);

  removeEntry(b.tlid);
  removeEntry(b.tlid);

  expect(sent).toHaveLength(1);
});

test("play, shuffle, clear and the modes send their commands", () => {
  serve([a, b, c]);

  playEntry(c.tlid);
  playEntry(a.tlid); // The current one has no "Play".
  shuffle();
  clear();
  toggleMode("repeat");

  expect(sent.map(({ path }) => path)).toEqual([
    "queue/play",
    "queue/shuffle",
    "queue/clear",
    "options",
  ]);
  expect(bodies()).toEqual([{ tlid: 3 }, {}, {}, { repeat: true }]);
});

test("shuffle and clear do nothing when there is nothing to do", () => {
  serve([a]);

  shuffle();
  clear();

  expect(sent).toEqual([]);
});

test.each([
  ["an empty queue", [], null, false, [true, true]],
  ["only the current song", [a], a, false, [true, true]],
  ["one song to come", [a, b], a, false, [true, false]],
  ["two songs to come", [a, b, c], a, false, [false, false]],
  ["random mode", [a, b, c], a, true, [true, false]],
])(
  "shuffle and clear are disabled when they can do nothing: %s",
  (_, queue, current, random, disabled) => {
    serve(queue, current);
    store.setState(({ player }) => ({
      player: player && { ...player, options: { ...player.options, random } },
    }));

    const { result } = renderHook(useQueueTools);

    const { shuffle, clear } = result.current;
    expect([shuffle.disabled, clear.disabled]).toEqual(disabled);
  },
);

test("a mode is disabled until the player is known", () => {
  const { result } = renderHook(() => useMode("repeat"));

  expect(result.current).toMatchObject({ pressed: false, disabled: true });
});

test("a second press on Shuffle while the first is pending sends nothing", () => {
  serve([a, b, c]);

  shuffle();
  shuffle();

  expect(sent.map(({ path }) => path)).toEqual(["queue/shuffle"]);
});
