import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import {
  dismissCommand,
  runCommand,
  sendCommand,
  useCommand,
} from "./commands";
import { store } from "./store";

/** One request at a time, answered when the test decides. */
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  store.setState(store.getInitialState(), true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

const command = (name = "play") => store.getState().commands[name];

function answer(status: number, body?: string) {
  fetchMock.mockResolvedValueOnce(new Response(body ?? null, { status }));
}

test("API requests are resolved against the page address", async () => {
  history.replaceState(null, "", "/music/party/?guest=1#/queue");
  answer(204);

  await runCommand("volume", "mixer/volume", { volume: 65 });

  const [url, request] = fetchMock.mock.calls[0] ?? [];
  expect(new URL(url as URL).pathname).toBe("/music/party/api/mixer/volume");
  expect(request).toMatchObject({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"volume":65}',
  });
});

test("a command without details sends an empty object", async () => {
  answer(204);

  await runCommand("play", "playback/play");

  expect(fetchMock.mock.calls[0]?.[1]?.body).toBe("{}");
});

test("a command is pending until it is answered", async () => {
  answer(204);

  const done = runCommand("play", "playback/play");
  expect(command()).toEqual({ status: "pending" });
  const { result } = renderHook(() => useCommand("play"));
  expect(result.current).toEqual({ status: "pending" });

  expect(await done).toBe(true);
  expect(store.getState().commands).toEqual({});
});

test.each([
  [400, '{"code":"invalid_request","message":"no"}'],
  [404, "<html>nothing here</html>"],
  [502, ""],
  [500, "null"],
  [504, "<html>from a proxy</html>"],
])("a rejected command is shown as failed (%i)", async (status, body) => {
  answer(status, body);

  expect(await runCommand("play", "playback/play")).toBe(false);

  expect(command()).toEqual({ status: "failed", reason: "failed" });
});

test("a command that Mopidy did not get is shown as not done", async () => {
  answer(504, '{"code":"mopidy_timeout","message":"","sent":false}');

  await runCommand("play", "playback/play");

  expect(command()).toEqual({ status: "failed", reason: "not-done" });
});

test("a command that may still happen is shown as uncertain", async () => {
  answer(504, '{"code":"mopidy_timeout","message":"","sent":true}');
  await runCommand("sent", "playback/play");
  expect(command("sent")).toEqual({ status: "failed", reason: "uncertain" });

  fetchMock.mockRejectedValueOnce(new TypeError("network error"));
  await runCommand("network", "playback/play");
  expect(command("network")).toEqual({ status: "failed", reason: "uncertain" });

  vi.useFakeTimers();
  fetchMock.mockImplementationOnce(
    (_url, request) =>
      new Promise((_resolve, reject) => {
        request?.signal?.addEventListener("abort", () => {
          reject(new DOMException("aborted", "AbortError"));
        });
      }),
  );
  const slow = runCommand("slow", "playback/play");
  await vi.advanceTimersByTimeAsync(19_999);
  expect(command("slow")).toEqual({ status: "pending" });
  await vi.advanceTimersByTimeAsync(1);
  await slow;
  expect(command("slow")).toEqual({ status: "failed", reason: "uncertain" });
  expect(vi.getTimerCount()).toBe(0);
});

test("an older answer does not overwrite a newer command", async () => {
  const answers: ((response: Response) => void)[] = [];
  fetchMock.mockImplementation(
    () => new Promise((resolve) => answers.push(resolve)),
  );
  const older = runCommand("volume", "mixer/volume");
  const newer = runCommand("volume", "mixer/volume");

  answers[0]?.(new Response(null, { status: 500 }));
  expect(await older).toBe(false);
  expect(command("volume")).toEqual({ status: "pending" });

  answers[1]?.(new Response(null, { status: 204 }));
  expect(await newer).toBe(true);
  expect(command("volume")).toBeUndefined();
});

test("a failed command can be dismissed", async () => {
  answer(500);
  await runCommand("play", "playback/play");

  dismissCommand("play");

  expect(command()).toBeUndefined();
});

test("a pending command cannot be dismissed", async () => {
  answer(500);
  const done = runCommand("play", "playback/play");

  dismissCommand("play");
  expect(command()).toEqual({ status: "pending" });

  await done;
  expect(command()).toEqual({ status: "failed", reason: "failed" });
});

test("a failed command is pending when it is sent again", async () => {
  answer(500);
  await runCommand("play", "playback/play");

  answer(204);
  const again = runCommand("play", "playback/play");
  expect(command()).toEqual({ status: "pending" });

  await again;
  expect(command()).toBeUndefined();
});

test("a command that waits for its turn is pending and not sent", async () => {
  answer(204);
  let turnCame = () => {};
  const turn = new Promise<void>((resolve) => {
    turnCame = resolve;
  });

  const done = runCommand("add", "queue/add", {}, turn);
  await Promise.resolve();

  expect(command("add")).toEqual({ status: "pending" });
  expect(fetchMock).not.toHaveBeenCalled();
  turnCame();
  expect(await done).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("A name that is taken is not a failed command", async () => {
  answer(409, '{"code":"name_taken","message":"no"}');

  const done = sendCommand("save", "playlists/save", { name: "Friday" });

  expect((await done).result).toBe("taken");
  expect(store.getState().commands).toEqual({});
});
