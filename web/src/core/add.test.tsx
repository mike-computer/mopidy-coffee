import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { entry, snapshot, state } from "../test/messages";
import { fakeSources } from "../test/search";
import {
  forgetAdded,
  type Place,
  queuedUris,
  useAdd,
  useAddedText,
} from "./add";
import { dismissNotice } from "./notice";
import { applyMessage, store } from "./store";

let server: ReturnType<typeof fakeSources>;

beforeEach(() => {
  forgetAdded();
  store.setState(store.getInitialState(), true);
  server = fakeSources();
});

afterEach(async () => {
  vi.useRealTimers();
  // A command that is never answered would hold back those of the next test.
  for (let index = 0; index < server.commands.length; index++) {
    server.commands[index]!.answer(204);
    await act(() => settled());
  }
  dismissNotice();
  vi.unstubAllGlobals();
});

const settled = () =>
  new Promise((resolve) => {
    setTimeout(resolve);
  });

const sent = () => server.commands.map(({ body }) => body["uri"]);

const press = (uri: string, place: Place = "end") => {
  const view = renderHook(() => ({
    add: useAdd(uri, `Title of ${uri}`, place),
    said: useAddedText(),
  }));
  act(() => {
    view.result.current.add.onPress();
  });
  return view;
};

const answer = (index: number, status: number) =>
  act(async () => {
    server.commands[index]!.answer(status);
    await settled();
  });

test("a playlist is added by its own address", async () => {
  const view = renderHook(() => useAdd("m3u:a", "Friday", "end", "playlist"));

  act(() => {
    view.result.current.onPress();
  });
  await act(() => settled());

  expect(server.commands[0]!.body).toEqual({
    uri: "m3u:a",
    at: "end",
    playlist: true,
  });
});

test("Quick presses keep their order", async () => {
  const views = [press("a:1"), press("a:2"), press("a:3")];
  await act(() => settled());

  expect(sent()).toEqual(["a:1"]);
  expect(views.map((view) => view.result.current.add.pending)).toEqual([
    true,
    true,
    true,
  ]);
  await answer(0, 502);
  expect(sent()).toEqual(["a:1", "a:2"]);
  await answer(1, 204);
  await answer(2, 204);

  expect(sent()).toEqual(["a:1", "a:2", "a:3"]);
  expect(server.commands[0]!.path).toBe("queue/add");
  expect(server.commands[0]!.body).toEqual({ uri: "a:1", at: "end" });
  expect(views.map((view) => view.result.current.add.pending)).toEqual([
    false,
    false,
    false,
  ]);
});

test("a second press while the first is pending does nothing", async () => {
  const view = press("a:1");
  act(() => {
    view.result.current.add.onPress();
  });
  await act(() => settled());
  await answer(0, 204);

  expect(sent()).toEqual(["a:1"]);
});

test.each([
  ["now", "Playing Title of a:1"],
  ["next", "Playing next: Title of a:1"],
  ["end", "Added to the queue: Title of a:1"],
] as const)(
  "a success at %s is said, and shown for two seconds",
  async (place, said) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const view = renderHook(() => ({
      add: useAdd("a:1", "Title of a:1", place),
      said: useAddedText(),
    }));
    act(() => {
      view.result.current.add.onPress();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      server.commands[0]!.answer(204);
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(view.result.current.add.added).toBe(true);
    expect(view.result.current.said).toBe(said);
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(view.result.current.add.added).toBe(false);
  },
);

test("a failed addition says nothing and can be repeated", async () => {
  const view = press("a:1");
  await act(() => settled());
  await answer(0, 502);

  expect(view.result.current.add.added).toBe(false);
  expect(view.result.current.said).toBe("");
  act(() => {
    view.result.current.add.onPress();
  });
  await waitFor(() => {
    expect(sent()).toEqual(["a:1", "a:1"]);
  });
});

test("Play next is not offered in random mode", async () => {
  act(() => {
    applyMessage(
      snapshot({
        state: state({
          options: {
            repeat: false,
            random: true,
            single: false,
            consume: false,
          },
        }),
      }),
    );
  });

  const next = press("a:1", "next");
  expect(next.result.current.add.disabled).toBe(true);
  await act(() => settled());
  expect(sent()).toEqual([]);

  expect(press("a:1", "now").result.current.add.disabled).toBe(false);
  expect(press("a:1", "end").result.current.add.disabled).toBe(false);
  await waitFor(() => {
    expect(server.commands[0]?.body).toEqual({ uri: "a:1", at: "now" });
  });
});

test("songs that are playing or still to come are in the queue", () => {
  const queue = [entry(1), entry(2), entry(3)];

  expect(queuedUris(queue, { current: entry(2) }, false)).toEqual(
    new Set(["fake:2", "fake:3"]),
  );
  // In random mode and without a current entry, the order says nothing.
  const all = new Set(["fake:1", "fake:2", "fake:3"]);
  expect(queuedUris(queue, { current: entry(2) }, true)).toEqual(all);
  expect(queuedUris(queue, { current: null }, false)).toEqual(all);
});

test("A slow double press adds the song once", async () => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "performance"],
  });
  const view = renderHook(() => useAdd("d:1", "Title of d:1", "end"));
  const pressAndAnswer = async () => {
    await act(async () => {
      view.result.current.onPress();
      await vi.advanceTimersByTimeAsync(1);
      server.commands.at(-1)!.answer(204);
      await vi.advanceTimersByTimeAsync(1);
    });
  };
  await pressAndAnswer();

  await act(() => vi.advanceTimersByTimeAsync(400));
  act(() => {
    view.result.current.onPress();
  });
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(sent()).toEqual(["d:1"]);

  await act(() => vi.advanceTimersByTimeAsync(100));
  await pressAndAnswer();
  expect(sent()).toEqual(["d:1", "d:1"]);
});
