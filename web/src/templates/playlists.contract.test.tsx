/** How every look finds, opens and adds stored playlists. */
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { dismissNotice } from "../core/notice";
import { closeSearch, searchDepth } from "../core/search-page";
import { applyMessage } from "../core/store";
import { describeTemplates } from "../test/contract";
import { snapshot } from "../test/messages";
import {
  album,
  answered,
  complete,
  fakeSources,
  start,
  track,
} from "../test/search";

let server: ReturnType<typeof fakeSources>;

beforeEach(() => {
  server = fakeSources();
});

afterEach(async () => {
  act(closeSearch);
  await reached(0);
  // A command that is never answered would hold back those of the next test.
  for (let index = 0; index < server.commands.length; index++) {
    await act(async () => {
      server.commands[index]!.answer(204);
      await settled();
    });
  }
  act(dismissNotice);
  vi.unstubAllGlobals();
});

/** Until the browser has gone back, which takes a moment. */
const reached = (depth: number) =>
  waitFor(() => {
    expect(searchDepth()).toBe(depth);
  });

const settled = () =>
  new Promise((resolve) => {
    setTimeout(resolve);
  });

const dialog = () => screen.getByRole("dialog", { name: "Search" });
const inDialog = () => within(dialog());
const field = () =>
  inDialog().getByRole<HTMLInputElement>("textbox", {
    name: "Song, artist, album or link",
  });
const list = () => inDialog().getByRole("region", { name: "Results" });
const button = (name: string | RegExp) =>
  inDialog().getByRole("button", { name });
const noButton = (name: string | RegExp) =>
  inDialog().queryByRole("button", { name });
const press = (name: string | RegExp) => {
  fireEvent.click(button(name));
};
const key = (name: string) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: name });
/** What a screen reader is told. */
const said = () =>
  inDialog()
    .getAllByRole("status")
    .map((status) => status.textContent)
    .join(" | ");
/** The line below the name of an opened playlist. */
const facts = () => dialog().querySelector(".search-kind")?.textContent;
const title = () => dialog().querySelector(".search-name")?.textContent;
const headings = () =>
  inDialog()
    .queryAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);
const rows = () =>
  [...list().querySelectorAll("[data-pick]")].map((row) => row.textContent);
const focused = () => document.activeElement?.textContent;

const opener = () =>
  screen.getAllByRole("button", { name: /^(Find a song|Search$)/ })[0]!;

function open() {
  opener().focus();
  fireEvent.click(opener());
}

function submit(text: string) {
  fireEvent.change(field(), { target: { value: text } });
  fireEvent.submit(field().form!);
}

const send = (...lines: unknown[]) =>
  act(async () => {
    for (const line of lines) server.requests.at(-1)!.send(line);
    await settled();
  });

const playlist = (name: string) =>
  album(name, { uri: `m3u:${name}`, artists: [], trackCount: null });

const songs = (count: number) =>
  Array.from({ length: count }, (_, i) => track(`fake:${String(i + 1)}`));

async function listed(...names: string[]) {
  await send(
    start(["m3u"]),
    answered("m3u", { albums: names.map(playlist) }),
    complete,
  );
}

async function playlists(...names: string[]) {
  open();
  press("Playlists");
  await listed(...names);
}

async function opened(rows_: Parameters<typeof answered>[1]) {
  await playlists("Friday");
  press(/^Friday/);
  await send(start(["m3u"]), answered("m3u", rows_), complete);
}

async function back(depth: number) {
  press("Back");
  await reached(depth);
}

describeTemplates("playlists", (show) => {
  async function ready() {
    const view = await show();
    act(() => {
      applyMessage(snapshot());
    });
    return view;
  }

  test("Playlists stand below the folders", async () => {
    await ready();
    open();
    expect(rows()).toEqual(["Browse folders", "Playlists"]);

    submit("mua");
    await send(start(["m3u", "Files"]), answered("m3u"));
    expect(noButton("Playlists")).toBeNull();
    expect(noButton("Browse folders")).toBeNull();
    await send(answered("Files", { tracks: songs(1) }), complete);
    expect(rows().slice(-2)).toEqual(["Browse folders", "Playlists"]);

    submit("ann");
    await send(start(["Files"]), answered("Files"), complete);
    expect(rows()).toEqual(["Browse folders", "Playlists"]);

    press("Playlists");
    expect(server.requests.at(-1)!.body).toMatchObject({ type: "playlists" });
    await send(
      start(["m3u", "Spotify"]),
      answered("m3u", { albums: [playlist("Friday")] }),
      answered("Spotify", { albums: [playlist("Mine")] }),
      complete,
    );

    expect(title()).toBe("Playlists");
    expect(headings().slice(1)).toEqual([
      "Playlists · m3u",
      "Playlists · Spotify",
    ]);
    expect(button(/^Friday/)).toBeTruthy();
    expect(button(/^Mine/)).toBeTruthy();
    expect(said()).toContain("2 playlists");
    expect(noButton("Browse folders")).toBeNull();
  });

  test("No playlists yet", async () => {
    await ready();

    await playlists();

    expect(said()).toContain("There are no playlists yet.");
  });

  test("A source of playlists that failed can be tried again", async () => {
    await ready();
    open();
    press("Playlists");
    await send(
      start(["m3u", "Spotify"]),
      answered("m3u", { albums: [playlist("Friday")] }),
      answered("Spotify", {}, "timed_out"),
      complete,
    );
    expect(said()).toContain("Spotify did not answer.");
    expect(button(/^Friday/)).toBeTruthy();

    press("Try again");

    expect(server.requests).toHaveLength(2);
    expect(server.requests.at(-1)!.body).toMatchObject({ type: "playlists" });
    expect(button(/^Friday/)).toBeTruthy();
  });

  test("Songs with only a title say nothing more", async () => {
    await ready();
    await opened({
      tracks: [
        track("fake:1", { artists: [], lengthMs: null }),
        track("fake:2"),
      ],
    });
    expect(server.requests.at(-1)!.body).toMatchObject({
      type: "playlist",
      source: "m3u",
      uri: "m3u:Friday",
    });

    press(/^Title of fake:1/);

    expect(inDialog().queryByText("Unknown artist")).toBeNull();
    expect(inDialog().queryByText(/No length/)).toBeNull();
    expect(inDialog().getByText("Address")).toBeTruthy();
  });

  test("A playlist is found and added", async () => {
    await ready();

    await opened({ tracks: songs(12) });

    expect(title()).toBe("Friday");
    expect(facts()).toBe("Playlist · 12 songs");
    expect(said()).toContain("12 songs");
    expect(button("Play now: Friday, 12 songs")).toBeTruthy();
    expect(button("Play next: Friday, 12 songs")).toBeTruthy();
    await act(async () => {
      press("Add to end: Friday, 12 songs");
      await settled();
    });
    expect(server.commands.map(({ path, body }) => [path, body])).toEqual([
      ["queue/add", { uri: "m3u:Friday", at: "end", playlist: true }],
    ]);
  });

  test("A cut playlist says what adding takes", async () => {
    await ready();

    await opened({ tracks: songs(3), more: true });

    expect(said()).toContain("Only the first 500 songs are listed.");
    expect(facts()).toBe("Playlist · adds its first 500 songs");
    expect(button("Add to end: Friday, its first 500 songs")).toBeTruthy();
  });

  test.each([
    [1, "Playlist · 1 song"],
    [0, "Playlist"],
  ])(
    "A playlist with one song or none offers nothing for all (%i)",
    async (count, line) => {
      await ready();

      await opened({ tracks: songs(count) });

      expect(facts()).toBe(line);
      expect(noButton(/^Add to end: Friday/)).toBeNull();
    },
  );

  test("A playlist is opened with the keys, which play nothing of it", async () => {
    await ready();
    await playlists("Friday");

    key("ArrowDown");
    expect(focused()).toContain("Friday");
    fireEvent.keyDown(document.activeElement!, {
      key: "Enter",
      shiftKey: true,
    });
    await act(settled);
    expect(server.requests).toHaveLength(1);
    expect(server.commands).toEqual([]);
    key("Enter");

    expect(server.requests.at(-1)!.body).toMatchObject({ type: "playlist" });
  });

  test("The phone's back button leaves one step at a time", async () => {
    await ready();
    open();
    act(() => {
      list().focus();
    });
    key("ArrowDown");
    key("ArrowDown");
    expect(focused()).toBe("Playlists");
    key("Enter");
    await listed("Friday");
    key("ArrowDown");
    key("Enter");
    await send(start(["m3u"]), answered("m3u", { tracks: songs(2) }), complete);
    expect(title()).toBe("Friday");

    const goBack = async (depth: number) => {
      act(() => {
        window.history.back();
      });
      await reached(depth);
    };
    await goBack(2);
    expect(title()).toBe("Playlists");
    expect(button(/^Friday/)).toBeTruthy();
    await goBack(1);
    expect(rows()).toEqual(["Browse folders", "Playlists"]);
    await goBack(0);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener());
    expect(server.requests).toHaveLength(2);
  });

  test("Going back returns to the same playlist", async () => {
    await ready();
    await playlists("Friday", "Saturday");
    // As a click does in a browser.
    act(() => {
      button(/^Saturday/).focus();
    });
    press(/^Saturday/);
    await send(start(["m3u"]), answered("m3u", { tracks: songs(2) }), complete);

    await back(2);

    expect(focused()).toContain("Saturday");
    expect(server.requests).toHaveLength(2);
  });
});
