import { afterEach, beforeEach, expect, test, vi } from "vitest";

import {
  album,
  answered,
  artist,
  complete,
  fakeSources,
  folder,
  start,
  track,
} from "../test/search";
import {
  clearSearch,
  groupsOf,
  type Level,
  levelAt,
  noteOf,
  openSubject,
  outdate,
  refreshOutdated,
  retry,
  search,
  searchStore,
  stopSearch,
  type Subject,
} from "./search";

let server: ReturnType<typeof fakeSources>;

beforeEach(() => {
  server = fakeSources();
});

afterEach(() => {
  clearSearch();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const state = () => searchStore.getState();
const level = (): Level => state().levels.at(-1)!;
const request = (index = -1) => server.requests.at(index)!;

/** Until everything that was sent has been read. */
const settled = () =>
  new Promise((resolve) => {
    setTimeout(resolve);
  });

async function send(index: number, ...lines: unknown[]) {
  for (const line of lines) request(index).send(line);
  await settled();
}

/** The sources of the blocks, in their order. */
const blocks = () =>
  groupsOf(level(), { kind: "all", source: null }).map(
    ({ source, type }) => `${source.name} ${type}`,
  );

const songs = (...uris: string[]) => ({
  tracks: uris.map((uri) => track(uri)),
});

test("A text of spaces is not searched", () => {
  search("   ");
  search("");

  expect(server.requests).toEqual([]);
  expect(state().levels).toEqual([]);
});

test("a search is asked for the trimmed text", () => {
  search("  mua  ");

  expect(request().path).toBe("search");
  expect(request().body).toEqual({
    session: expect.any(String) as string,
    text: "mua",
  });
  expect(state().draft).toBe("mua");
});

test("Late results never appear", async () => {
  search("one");
  await send(0, start(["a"]));

  search("two");
  expect(request(0).aborted).toBe(true);
  await send(1, start(["a"]), answered("a", songs("a:2")), complete);

  expect(state().levels).toHaveLength(1);
  expect(level().sources[0]!.tracks.map(({ uri }) => uri)).toEqual(["a:2"]);
  expect(level().status).toBe("done");
});

test("Submitting the same text again keeps the running search", async () => {
  search("mua");
  await send(0, start(["a", "b"]), answered("a", songs("a:1")));
  openSubject(
    { kind: "album", source: "a", uri: "a:x", name: "X", artists: [] },
    1,
  );
  const before = state().levels[0];

  search("mua ");

  expect(server.requests.map(({ path }) => path)).toEqual(["search", "open"]);
  expect(request(1).aborted).toBe(true);
  expect(state().levels).toEqual([before]);
});

test("a finished search is asked again", async () => {
  search("mua");
  await send(0, start(["a"]), answered("a"), complete);

  search("mua");

  expect(server.requests).toHaveLength(2);
});

test("sources that cannot search are not listed", async () => {
  search("mua");
  const message = start(["a", "b"]);
  message.sources[1]!.status = "not_supported";

  await send(0, message);

  expect(level().sources.map(({ id }) => id)).toEqual(["a"]);
});

test("A source that answers at the second attempt comes last", async () => {
  search("mua");
  await send(
    0,
    start(["a", "b"]),
    answered("a", {}, "failed"),
    answered("b", songs("b:1")),
    complete,
  );

  retry(level().id);
  await send(1, start(["a"]), answered("a", songs("a:1")), complete);

  expect(blocks()).toEqual(["b tracks", "a tracks"]);
});

test("a source that answered partly keeps its place when asked again", async () => {
  search("mua");
  await send(
    0,
    start(["a", "b"]),
    answered("a", songs("a:1"), "timed_out"),
    answered("b", songs("b:1")),
    complete,
  );

  retry(level().id);
  expect(blocks()).toEqual(["a tracks", "b tracks"]);
  await send(1, start(["a"]), answered("a", songs("a:2")), complete);

  expect(blocks()).toEqual(["a tracks", "b tracks"]);
});

test("Only the sources that failed are asked again", async () => {
  search("mua");
  await send(
    0,
    start(["a", "b", "c"]),
    answered("a", songs("a:1")),
    answered("b", {}, "failed"),
    answered("c", {}, "timed_out"),
    complete,
  );

  retry(level().id);

  expect(server.requests).toHaveLength(2);
  expect(request().body).toMatchObject({ text: "mua", sources: ["b", "c"] });
  expect(level().sources.map(({ status }) => status)).toEqual([
    "done",
    "searching",
    "searching",
  ]);
  expect(level().status).toBe("searching");
  // The first line of a retry says nothing new.
  await send(1, start(["b", "c"]));
  expect(level().sources.map(({ id }) => id)).toEqual(["a", "b", "c"]);
  await send(1, answered("b"), answered("c"), complete);
  expect(level().sources[0]!.tracks).toHaveLength(1);
});

test.each(["breaking off", "ending early"])(
  "A stream that breaks off keeps its results (%s)",
  async (how) => {
    search("mua");
    await send(0, start(["a", "b"]), answered("a", songs("a:1")));

    if (how === "breaking off") request().breakOff();
    else request().end();
    await settled();

    expect(level().sources.map(({ status }) => status)).toEqual([
      "done",
      "failed",
    ]);
    expect(level().sources[0]!.tracks).toHaveLength(1);
    expect(noteOf(level())).toEqual({
      text: "b did not answer.",
      action: "retry",
    });
  },
);

test("A search can be stopped", async () => {
  search("mua");
  await send(0, start(["a", "b"]), answered("a", songs("a:1")));

  stopSearch(level().id);
  await settled();

  expect(request().aborted).toBe(true);
  expect(level().sources.map(({ status }) => status)).toEqual([
    "done",
    "stopped",
  ]);
  expect(level().sources[0]!.tracks).toHaveLength(1);
  expect(noteOf(level())).toEqual({
    text: "Stopped before b answered.",
    action: "retry",
  });
});

test("A search can be stopped before its sources are known", async () => {
  search("mua");

  stopSearch(level().id);
  await settled();

  expect(request().aborted).toBe(true);
  expect(noteOf(level())).toEqual({ text: "Stopped.", action: "retry" });
  retry(level().id);
  expect(request().body).not.toHaveProperty("sources");
  await send(1, start(["a"]), answered("a", songs("a:1")), complete);
  expect(noteOf(level())).toEqual({ text: "1 result", action: null });
});

test("an opened item is asked of its source and keeps the search running", async () => {
  search("mua");
  await send(0, start(["a"]));

  openSubject({ kind: "artist", source: "a", uri: null, name: "Muse" }, 1);
  openSubject(
    { kind: "album", source: "a", uri: "a:x", name: "X", artists: [] },
    2,
  );

  expect(request(1).body).toMatchObject({
    source: "a",
    type: "artist",
    name: "Muse",
  });
  expect(request(1).body).not.toHaveProperty("uri");
  expect(request(2).body).toMatchObject({ type: "album", uri: "a:x" });
  expect(request(0).aborted).toBe(false);
  expect(state().levels.map(({ id }) => id)).toHaveLength(3);
  // Opening from a lower level drops those above, and what they asked for.
  openSubject(
    { kind: "album", source: "a", uri: "a:y", name: "Y", artists: [] },
    1,
  );
  expect(request(1).aborted).toBe(true);
  expect(request(2).aborted).toBe(true);
  expect(state().levels).toHaveLength(2);
});

test("an opened item that failed is asked again as a whole", async () => {
  search("mua");
  openSubject(
    { kind: "album", source: "a", uri: "a:x", name: "X", artists: [] },
    1,
  );
  await send(1, start(["a"]), answered("a", {}, "failed"), complete);

  retry(level().id);

  expect(request().body).toEqual(request(1).body);
});

test.each([
  ["a text that cannot be searched", "invalid"],
  ["a server that cannot be reached", "lost"],
] as const)("%s is explained", async (_, status) => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response("{}", { status: status === "invalid" ? 400 : 503 }),
    ),
  );

  search("(");
  await settled();

  expect(level().status).toBe(status);
  expect(noteOf(level())).toEqual(
    status === "invalid"
      ? {
          text: "There is nothing to search for in this text.",
          action: null,
        }
      : { text: "No connection to Mopidy Coffee.", action: "retry" },
  );
});

test("a note says what is being searched", async () => {
  search("mua");
  expect(noteOf(level())).toEqual({ text: "Searching…", action: "stop" });

  await send(0, start(["local", "Spotify", "YouTube"]));
  expect(noteOf(level()).text).toBe("Searching local, Spotify and YouTube…");
  await send(0, answered("local", {}, "failed"), answered("Spotify"));
  expect(noteOf(level())).toEqual({
    text: "Searching YouTube…",
    action: "stop",
  });
  await send(0, answered("YouTube", {}, "timed_out"), complete);
  expect(noteOf(level())).toEqual({
    text: "local and YouTube did not answer.",
    action: "retry",
  });
});

test("a note counts what was found", async () => {
  search("mua");
  await send(
    0,
    start(["a"]),
    answered("a", {
      ...songs("a:1", "a:2"),
      artists: [artist("Muse")],
      albums: [album("X")],
    }),
    complete,
  );
  expect(noteOf(level())).toEqual({ text: "4 results", action: null });

  openSubject(
    { kind: "album", source: "a", uri: "a:x", name: "X", artists: [] },
    1,
  );
  await send(1, start(["a"]), answered("a", songs("a:1", "a:2")), complete);
  expect(noteOf(level()).text).toBe("2 songs");

  search("https://youtu.be/x");
  await send(2, start(["a"], true), answered("a", songs("a:1")), complete);
  expect(noteOf(level()).text).toBe("1 song");
});

test("a note says that nothing was found", async () => {
  search("mua");
  await send(0, start(["a"]), answered("a"), complete);
  expect(noteOf(level()).text).toBe("Nothing was found.");

  search("https://youtu.be/x");
  await send(1, start([], true), complete);
  expect(noteOf(level()).text).toBe("Nothing was found at this link.");

  openSubject({ kind: "artist", source: "a", uri: null, name: "Muse" }, 1);
  await send(2, start(["a"]), answered("a"), complete);
  expect(noteOf(level()).text).toBe("Nothing is listed here.");
});

test("lists are cut under All, and filters and an opened item are not", async () => {
  const many = Array.from({ length: 7 }, (_, i) => track(`a:${String(i)}`));
  const names = ["1", "2", "3", "4"];
  search("mua");
  await send(
    0,
    start(["a", "b"]),
    answered("a", {
      tracks: many,
      artists: names.map((name) => artist(name)),
      albums: names.map((name) => album(name)),
    }),
    answered("b", songs("b:1")),
    complete,
  );
  const sizes = (filters: Parameters<typeof groupsOf>[1]) =>
    groupsOf(level(), filters).map(
      ({ source, type, rows, total }) =>
        `${source.id} ${type} ${String(rows.length)}/${String(total)}`,
    );

  expect(sizes({ kind: "all", source: null })).toEqual([
    "a tracks 5/7",
    "a artists 3/4",
    "a albums 3/4",
    "b tracks 1/1",
  ]);
  expect(sizes({ kind: "tracks", source: null })).toEqual([
    "a tracks 7/7",
    "b tracks 1/1",
  ]);
  expect(sizes({ kind: "artists", source: "b" })).toEqual([]);
  expect(sizes({ kind: "all", source: "b" })).toEqual(["b tracks 1/1"]);

  openSubject(
    { kind: "album", source: "a", uri: "a:x", name: "X", artists: [] },
    1,
  );
  await send(1, start(["a"]), answered("a", { tracks: many }), complete);
  expect(sizes({ kind: "artists", source: "b" })).toEqual(["a tracks 7/7"]);
});

test("a new search keeps the type and shows every source", async () => {
  const { setKind, setSource } = await import("./search");
  setKind("albums");
  setSource("a");

  search("mua");

  expect(state().kind).toBe("albums");
  expect(state().source).toBeNull();
});

const jazz = {
  kind: "folder",
  source: "a",
  uri: "a:jazz",
  name: "Jazz",
} as const;

/** The only source of a folder has answered. */
async function opened(
  rows: Parameters<typeof answered>[1],
  status = "done",
  subject: Subject = jazz,
) {
  openSubject(subject, 0);
  await send(-1, start(["a"]), answered("a", rows, status), complete);
}

test("a folder is asked for by its source and address", () => {
  openSubject(jazz, 0);

  expect(request().path).toBe("open");
  expect(request().body).toEqual({
    session: expect.any(String) as string,
    source: "a",
    type: "folder",
    uri: "a:jazz",
  });
});

test("a folder lists folders first, then songs, artists and albums", async () => {
  await opened({
    albums: [album("B")],
    artists: [artist("A")],
    ...songs("a:1"),
    folders: [folder("Sub")],
  });

  expect(blocks()).toEqual(["a folders", "a tracks", "a artists", "a albums"]);
});

test.each([
  ["1 song", songs("a:1")],
  ["2 songs", songs("a:1", "a:2")],
  ["1 entry", { folders: [folder("Sub")] }],
  ["3 entries", { folders: [folder("Sub")], ...songs("a:1", "a:2") }],
])("a folder counts its %s", async (text, rows) => {
  await opened(rows);

  expect(noteOf(level()).text).toBe(text);
});

test.each([
  ["1 source", ["a"]],
  ["2 sources", ["a", "b"]],
])("the list of sources counts %s", async (text, ids) => {
  openSubject({ kind: "browse" }, 0);
  const lines = ids.map((id) => answered(id, { folders: [folder(id)] }));

  await send(-1, start(ids), ...lines, complete);

  expect(noteOf(level()).text).toBe(text);
});

test("A cut folder says so", async () => {
  await opened({ folders: [folder("Sub"), folder("Other")], more: true });

  expect(noteOf(level())).toEqual({
    text: "Only the first 2 entries are listed.",
    action: null,
  });
});

test("A folder that failed can be tried again", async () => {
  await opened({ folders: [folder("Sub")] }, "failed");
  expect(noteOf(level())).toEqual({
    text: "a did not answer.",
    action: "retry",
  });
  expect(blocks()).toEqual(["a folders"]);

  retry(level().id);

  expect(request().body).toMatchObject({ type: "folder", uri: "a:jazz" });
  // The names stay in their place meanwhile.
  expect(blocks()).toEqual(["a folders"]);
});

test("A folder whose source has gone is empty", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response(null, { status: 400 })),
  );

  openSubject(jazz, 0);
  await settled();

  expect(noteOf(level())).toEqual({
    text: "Nothing is listed here.",
    action: null,
  });
});

test("The sources are listed anew every time", async () => {
  await opened({ folders: [folder("a")] }, "done", { kind: "browse" });

  openSubject({ kind: "browse" }, 0);

  expect(server.requests.map(({ body }) => body)).toEqual([
    { session: expect.any(String) as string, type: "sources" },
    { session: expect.any(String) as string, type: "sources" },
  ]);
});

test("the deepest level is shown when the history is deeper", () => {
  search("mua");

  // As after a reload, which keeps the history and nothing else.
  expect(levelAt(state(), 3)).toBe(level());
});

test("another page drops the one that was opened before", () => {
  openSubject(jazz, 0);

  openSubject({ ...jazz, uri: "a:rock" }, 0);

  expect(request(0).aborted).toBe(true);
  expect(state().levels).toHaveLength(1);
});

const playlists: Subject = { kind: "playlists" };
const friday: Subject = {
  kind: "playlist",
  source: "m3u",
  uri: "m3u:Friday.m3u8",
  name: "Friday",
};

const albums = (count: number) =>
  Array.from({ length: count }, (_, nth) => album(String(nth)));

test("the playlists and one of them are asked for", () => {
  openSubject(playlists, 0);
  openSubject(friday, 1);

  expect(server.requests.map(({ path, body }) => [path, body])).toEqual([
    ["open", { session: expect.any(String) as string, type: "playlists" }],
    [
      "open",
      {
        session: expect.any(String) as string,
        type: "playlist",
        source: "m3u",
        uri: "m3u:Friday.m3u8",
      },
    ],
  ]);
});

test.each([
  [playlists, { albums: albums(1) }, "1 playlist"],
  [playlists, { albums: albums(3) }, "3 playlists"],
  [playlists, {}, "There are no playlists yet."],
  [
    playlists,
    { albums: albums(2000), more: true },
    "Only the first 2000 entries are listed.",
  ],
  [friday, songs(...Array.from("abcdefghijkl")), "12 songs"],
  [friday, songs("a"), "1 song"],
  [friday, {}, "Nothing is listed here."],
  [
    friday,
    { ...songs("a", "b"), more: true },
    "Only the first 2 songs are listed.",
  ],
])("a note about playlists (%#)", async (subject, rows, text) => {
  openSubject(subject, 0);
  await send(0, start(["m3u"]), answered("m3u", rows), complete);

  expect(noteOf(level())).toEqual({ text, action: null });
});

test("The list stays while it is asked for again", async () => {
  openSubject(playlists, 0);
  await send(
    0,
    start(["m3u"]),
    answered("m3u", { albums: albums(200) }),
    complete,
  );
  const { id } = level();

  outdate(id);
  refreshOutdated(id);
  // Once, until it changes again.
  refreshOutdated(id);
  await send(1, start(["m3u"]));

  expect(request().body).toMatchObject({ type: "playlists" });
  expect(level().id).toBe(id);
  expect(level().sources[0]!.albums).toHaveLength(200);
  await send(1, answered("m3u", { albums: albums(201) }), complete);
  expect(level().sources[0]!.albums).toHaveLength(201);
  expect(server.requests).toHaveLength(2);
});

test("asking again drops the request that still runs", async () => {
  openSubject(playlists, 0);
  await send(0, start(["m3u"]));

  outdate(level().id);
  refreshOutdated(level().id);

  expect(request(0).aborted).toBe(true);
  expect(server.requests).toHaveLength(2);
  await send(1, start(["m3u"]), answered("m3u", { albums: albums(2) }));
  expect(level().sources[0]!.albums).toHaveLength(2);
});

test("A list that a playlist was opened from is asked again on the way back", async () => {
  openSubject(playlists, 0);
  await send(0, start(["m3u", "tube"]), answered("m3u", { albums: albums(2) }));
  openSubject(friday, 1);
  // The server ends the first request for the second.
  await send(0, { type: "end", reason: "replaced" });

  const [list] = state().levels;
  expect(noteOf(list!).text).not.toContain("did not answer");
  refreshOutdated(list!.id);

  expect(request().body).toMatchObject({ type: "playlists" });
  expect(noteOf(state().levels[0]!).text).toBe("Searching tube…");
  expect(state().levels[0]!.sources[0]!.albums).toHaveLength(2);
});
