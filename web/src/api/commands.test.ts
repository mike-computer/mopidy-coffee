import { afterEach, expect, test, vi } from "vitest";

import { postCommand } from "./commands";

afterEach(() => {
  vi.unstubAllGlobals();
});

test.each([
  [
    200,
    '{"undo":"9f2c4e1ab03d5577"}',
    { result: "done", undo: "9f2c4e1ab03d5577" },
  ],
  // Done, but nothing to undo it with.
  [200, "<html>from a proxy</html>", { result: "done", undo: null }],
  [200, '{"undo":5}', { result: "done", undo: null }],
  [204, null, { result: "done", undo: null }],
  [502, null, { result: "failed", undo: null }],
])("an answer is read (%i %s)", async (status, body, answer) => {
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(body, { status })));

  expect(await postCommand("queue/clear", {})).toEqual(answer);
});
