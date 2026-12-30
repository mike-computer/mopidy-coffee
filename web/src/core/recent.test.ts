import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { fakeSources, start } from "../test/search";
import { readRecent, writeRecent } from "./recent";

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** What a page that is opened now would know. */
async function visit() {
  vi.resetModules();
  return await import("./search");
}

/** Search for each text, with a server that lists one source. */
async function searchFor(...texts: string[]) {
  const session = await visit();
  const { requests } = fakeSources();
  for (const text of texts) {
    session.search(text);
    requests.at(-1)?.send(start(["a"]));
    await vi.waitFor(() => {
      expect(session.searchStore.getState().recent[0]).toBe(text);
    });
  }
  return session;
}

test("Recent searches are offered on the next visit", async () => {
  await searchFor("mua", "queen", "Mua");

  const next = await visit();

  expect(next.searchStore.getState().recent).toEqual(["Mua", "queen"]);
});

test("only the last eight texts are kept, newest first", async () => {
  await searchFor("1", "2", "3", "4", "5", "6", "7", "8", "9");

  expect(readRecent()).toEqual(["9", "8", "7", "6", "5", "4", "3", "2"]);
});

test("a rejected text is not kept", async () => {
  const session = await visit();
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response("{}", { status: 400 })),
  );

  session.search("(");
  await vi.waitFor(() => {
    expect(session.searchStore.getState().levels[0]?.status).toBe("invalid");
  });

  expect(readRecent()).toEqual([]);
});

test("Recent searches can be cleared", async () => {
  const session = await searchFor("mua");

  session.clearRecent();

  expect(session.searchStore.getState().recent).toEqual([]);
  expect((await visit()).searchStore.getState().recent).toEqual([]);
});

test("Blocked storage does not break the search", async () => {
  const blocked = () => {
    throw new DOMException("blocked", "SecurityError");
  };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);

  const session = await searchFor("mua");

  expect(session.searchStore.getState().levels[0]?.sources).toHaveLength(1);
});

test.each(["nonsense", '{"a":1}', "[1,2]", "null"])(
  "a stored value that is not a list of texts is ignored: %s",
  (value) => {
    localStorage.setItem("mopidy-coffee.searches", value);

    expect(readRecent()).toEqual([]);
  },
);

test("what is written is read", () => {
  writeRecent(["a", "b"]);

  expect(readRecent()).toEqual(["a", "b"]);
});
