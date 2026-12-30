import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { fakeSources } from "../test/search";
import {
  clearSearch,
  levelAt,
  searchStore,
  setDraft,
  type Subject,
} from "./search";
import {
  backInSearch,
  closeSearch,
  openInSearch,
  openSearch,
  resetSearch,
  searchDepth,
  submitSearch,
  useSearchDepth,
} from "./search-page";

const artist: Subject = {
  kind: "artist",
  source: "a",
  uri: null,
  name: "Muse",
};
const album: Subject = {
  kind: "album",
  source: "a",
  uri: "a:x",
  name: "X",
  artists: [],
};

let server: ReturnType<typeof fakeSources>;

beforeEach(() => {
  window.history.replaceState(null, "", "#/queue");
  server = fakeSources();
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  closeSearch();
  await reached(0);
  clearSearch();
  vi.unstubAllGlobals();
});

const levels = () => searchStore.getState().levels;

/** Until the browser has gone back, which takes a moment. */
const reached = (depth: number) =>
  waitFor(() => {
    expect(searchDepth()).toBe(depth);
  });

/** The popup with an artist opened from the results, then one of its albums. */
function openAlbum() {
  openSearch();
  submitSearch("mua");
  openInSearch(artist);
  openInSearch(album);
  expect(searchDepth()).toBe(3);
}

test("opening the popup adds one step without a new address", () => {
  const { result } = renderHook(() => useSearchDepth());

  act(() => {
    openSearch();
    openSearch();
  });

  expect(result.current).toBe(1);
  expect(window.location.hash).toBe("#/queue");
});

test("Pressing Escape several times does not leave the page", async () => {
  openSearch();
  const go = vi.spyOn(window.history, "go");

  backInSearch();
  backInSearch();
  backInSearch();

  await reached(0);
  expect(go.mock.calls).toEqual([[-1]]);
  expect(window.location.hash).toBe("#/queue");
});

test("An album opened from an artist leads back to the artist", async () => {
  openAlbum();

  backInSearch();
  await reached(2);
  expect(levels()[searchDepth() - 1]!.subject).toEqual(artist);
  backInSearch();
  await reached(1);

  expect(server.requests.map(({ path }) => path)).toEqual([
    "search",
    "open",
    "open",
  ]);
});

test("The close button closes everything", async () => {
  openAlbum();

  closeSearch();

  await reached(0);
  expect(window.location.hash).toBe("#/queue");
});

test("A new search from an opened album starts at the results", async () => {
  openAlbum();

  submitSearch("queen");

  await reached(1);
  expect(levels().map(({ subject }) => subject)).toEqual([
    { kind: "search", text: "queen" },
  ]);
});

test("a blank text leaves an opened album open", () => {
  openAlbum();

  submitSearch("  ");

  expect(searchDepth()).toBe(3);
  expect(levels()).toHaveLength(3);
});

test("Clearing the field starts anew with an album open", async () => {
  openAlbum();
  setDraft("mua");

  resetSearch();

  await reached(1);
  expect(levels()).toEqual([]);
  expect(searchStore.getState().draft).toBe("");
  backInSearch();
  await reached(0);
});

test("something opened while the popup is closed opens it", () => {
  openInSearch(album);

  expect(searchDepth()).toBe(1);
  expect(shown()).toEqual(album);
  expect(window.location.hash).toBe("#/queue");
});

test("the popup closes when the browser does not go back", () => {
  vi.useFakeTimers();
  vi.spyOn(window.history, "go").mockImplementation(() => undefined);
  openSearch();
  const { result } = renderHook(() => useSearchDepth());

  closeSearch();
  act(() => {
    vi.advanceTimersByTime(499);
  });
  expect(result.current).toBe(1);
  act(() => {
    vi.advanceTimersByTime(1);
  });

  expect(result.current).toBe(0);
  expect(window.location.hash).toBe("#/queue");
});

/** What the popup shows at this step, or nothing for the start page. */
const shown = () => levelAt(searchStore.getState(), searchDepth())?.subject;

const browse: Subject = { kind: "browse" };
const top: Subject = { kind: "folder", source: "a", uri: "a:top", name: "A" };
const sub: Subject = { kind: "folder", source: "a", uri: "a:sub", name: "Sub" };

/** One step back, and what is shown then. */
async function back(depth: number) {
  backInSearch();
  await reached(depth);
  return shown();
}

test("Browsing leads from the start page to an album and back", async () => {
  openSearch();
  for (const subject of [browse, top, sub, album]) openInSearch(subject);
  expect(searchDepth()).toBe(5);
  expect(shown()).toEqual(album);

  expect(await back(4)).toEqual(sub);
  expect(await back(3)).toEqual(top);
  expect(await back(2)).toEqual(browse);
  expect(await back(1)).toBeUndefined();
  await back(0);

  expect(server.requests).toHaveLength(4);
  expect(window.location.hash).toBe("#/queue");
});

test("Browsing leads from the start page to an album and back, also after a reload in between", async () => {
  openSearch();
  openInSearch(browse);
  openInSearch(top);
  // A reload keeps the history, and nothing else.
  clearSearch();

  openInSearch(sub);
  expect(shown()).toEqual(sub);

  expect(await back(3)).toBeUndefined();
  openInSearch(album);
  expect(shown()).toEqual(album);
  expect(await back(3)).toBeUndefined();
});

test("The last search is still there afterwards", async () => {
  openSearch();
  submitSearch("mua");
  closeSearch();
  await reached(0);
  openInSearch(album);
  expect(shown()).toEqual(album);
  closeSearch();
  await reached(0);

  openSearch();

  expect(shown()).toEqual({ kind: "search", text: "mua" });
  expect(server.requests.map(({ path }) => path)).toEqual(["search", "open"]);
});

test("the popup that is opened by itself starts at the start page", async () => {
  openInSearch(album);
  closeSearch();
  await reached(0);

  openSearch();

  expect(shown()).toBeUndefined();
});

test("A search from an album of the page starts at the results", async () => {
  openInSearch(album);

  submitSearch("queen");

  expect(searchDepth()).toBe(1);
  expect(shown()).toEqual({ kind: "search", text: "queen" });
  await back(0);
  expect(window.location.hash).toBe("#/queue");
});

test("a search for a name opens the popup at its results", () => {
  submitSearch("queen");

  expect(searchDepth()).toBe(1);
  expect(shown()).toEqual({ kind: "search", text: "queen" });
});

test("A new search from an opened folder shows the search", async () => {
  openSearch();
  openInSearch(browse);
  openInSearch(top);

  submitSearch("queen");

  await reached(1);
  expect(shown()).toEqual({ kind: "search", text: "queen" });
});

test("`/` in an opened folder keeps the folder", () => {
  openSearch();
  openInSearch(browse);
  openInSearch(top);

  openSearch();

  expect(searchDepth()).toBe(3);
  expect(shown()).toEqual(top);
});

test("The close button closes a page that was opened two steps deep", async () => {
  openInSearch(album);
  openInSearch(artist);
  expect(searchDepth()).toBe(2);

  closeSearch();

  await reached(0);
  expect(window.location.hash).toBe("#/queue");
});

test("after a reload, the start page still lies below what is opened", async () => {
  openSearch();
  openInSearch(browse);
  clearSearch();
  openInSearch(top);
  openInSearch(sub);
  await back(3);
  await back(2);
  await back(1);

  openInSearch(album);

  await back(1);
  expect(shown()).toBeUndefined();
});

test("nothing is opened while the popup is closing", async () => {
  openSearch();
  closeSearch();

  openInSearch(album);

  await reached(0);
  expect(server.requests).toEqual([]);
});
