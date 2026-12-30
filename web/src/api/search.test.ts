import { afterEach, expect, test, vi } from "vitest";

import { fakeSources, start } from "../test/search";
import { type Answer, askSources } from "./search";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function ask() {
  const { requests } = fakeSources();
  const answers: Answer[] = [];
  const stream = askSources("search", { text: "x" }, (answer) => {
    answers.push(answer);
  });
  return { request: requests[0]!, answers, ...stream };
}

const bytes = (text: string) => new TextEncoder().encode(text);

test("a line and a letter cut in two by the network are put together", async () => {
  const { request, answers, ended } = ask();
  const line = bytes(`${JSON.stringify(start(["Ünïcode"]))}\n`);
  // In the middle of the two bytes of "Ü".
  const cut = line.indexOf(0xc3) + 1;

  request.sendBytes(line.slice(0, 5));
  request.sendBytes(line.slice(5, cut));
  request.sendBytes(line.slice(cut));
  request.send({ type: "end", reason: "complete" });

  expect(await ended).toBe("complete");
  expect(answers).toEqual([start(["Ünïcode"])]);
});

test("a stream that was replaced says so", async () => {
  const { request, ended } = ask();

  request.send({ type: "end", reason: "replaced" });

  expect(await ended).toBe("replaced");
});

test("a rejected request is invalid, any other refusal lost", async () => {
  for (const [status, expected] of [
    [400, "invalid"],
    [502, "lost"],
  ] as const) {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response("{}", { status })),
    );

    expect(await askSources("search", {}, () => undefined).ended).toBe(
      expected,
    );
  }
});

test("a server that cannot be reached is lost", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));

  expect(await askSources("search", {}, () => undefined).ended).toBe("lost");
});

test("an unreadable line loses the stream and drops the request", async () => {
  const { request, answers, ended } = ask();

  request.sendBytes(bytes('{"type":"nonsense"}\n'));

  expect(await ended).toBe("lost");
  expect(answers).toEqual([]);
  expect(request.aborted).toBe(true);
});

test("an end without its end line is lost", async () => {
  const { request, answers, ended } = ask();

  request.send(start(["a"]));
  request.end();

  expect(await ended).toBe("lost");
  expect(answers).toHaveLength(1);
});

test("30 s of silence lose the stream, and a line starts them anew", async () => {
  vi.useFakeTimers();
  const { request, ended } = ask();
  let result: string | undefined;
  void ended.then((value) => {
    result = value;
  });

  await vi.advanceTimersByTimeAsync(29_000);
  request.send(start(["a"]));
  await vi.advanceTimersByTimeAsync(29_000);
  expect(result).toBeUndefined();

  await vi.advanceTimersByTimeAsync(1_000);
  expect(result).toBe("lost");
  expect(request.aborted).toBe(true);
});
