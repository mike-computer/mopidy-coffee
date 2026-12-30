import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { fakeSources } from "../test/search";
import { clearSearch, searchStore, setDraft, type Subject } from "./search";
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

test("nothing is opened while the popup is closed", () => {
  openInSearch(album);

  expect(searchDepth()).toBe(0);
  expect(server.requests).toEqual([]);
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
