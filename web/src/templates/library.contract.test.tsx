/** How every look browses folders, and leads from a song to where it comes from. */
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { covers } from "../core/covers";
import { dismissNotice } from "../core/notice";
import { closeSearch, searchDepth } from "../core/search-page";
import { applyMessage } from "../core/store";
import { findAxeViolations } from "../test/axe";
import { describeTemplates } from "../test/contract";
import { entry, snapshot, state } from "../test/messages";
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

let server: ReturnType<typeof fakeSources>;

beforeEach(() => {
  server = fakeSources();
  covers.setState({}, true);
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
  vi.restoreAllMocks();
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
/** What a screen reader is told. */
const said = () =>
  inDialog()
    .getAllByRole("status")
    .map((status) => status.textContent)
    .join(" | ");
/** The line below the name of an opened folder. */
const facts = () => dialog().querySelector(".search-kind")?.textContent;
const title = () => dialog().querySelector(".search-name")?.textContent;
const headings = () =>
  inDialog()
    .queryAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);

function open() {
  const opener = screen.getAllByRole("button", {
    name: /^(Find a song|Search$)/,
  })[0]!;
  opener.focus();
  fireEvent.click(opener);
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

async function back(depth: number) {
  press("Back");
  await reached(depth);
}

/** The sources "Files" and "Local" have answered with their folders. */
async function sourcesListed(names = ["Files", "Local"]) {
  await send(
    start(names),
    ...names.map((name) => answered(name, { folders: [folder(name)] })),
    complete,
  );
}

async function browse() {
  open();
  press("Browse folders");
  await sourcesListed();
}

const songs = (count: number) =>
  Array.from({ length: count }, (_, i) => track(`fake:${String(i + 1)}`));

/** The folder "Jazz" of the source "Files" is opened. */
async function jazz(rows: Parameters<typeof answered>[1], status = "done") {
  await browse();
  press("Files");
  await send(
    start(["Files"]),
    answered("Files", { folders: [folder("Jazz")] }),
    complete,
  );
  press("Jazz");
  await send(start(["Files"]), answered("Files", rows, status), complete);
}

/** The current song has an album with an address; of its artists, one has one. */
const current = entry(1, {
  title: "Now",
  artists: ["Ann", "Bob"],
  album: "Blue",
  albumUri: "fake:album:Blue",
  artistUris: [null, "fake:artist:Bob"],
});
const queued = entry(2, {
  title: "Later",
  artists: ["Cleo", "Dee"],
  album: "Red",
  artistUris: [null, "FAKE:artist:Dee"],
});

describeTemplates("a song leads to where it comes from", (show) => {
  async function ready() {
    const view = await show();
    const playback = {
      state: "paused" as const,
      current,
      positionMs: 0,
      streamTitle: null,
    };
    act(() => {
      applyMessage(
        snapshot({ state: state({ playback, queue: [current, queued] }) }),
      );
    });
    return view;
  }

  const details = () => screen.getByRole("dialog", { name: "Song details" });
  const inDetails = (name: string) =>
    within(details()).queryByRole("button", { name });
  const choose = (name: string) => {
    fireEvent.click(inDetails(name)!);
  };

  const openCurrent = (container: Element) => {
    const title = within(
      container.querySelector<HTMLElement>('[data-slot="song"]')!,
    ).getByRole("heading");
    fireEvent.click(within(title).getByRole("button"));
  };

  const openQueued = (container: Element) => {
    const opener = container.querySelector<HTMLElement>(
      '[data-tlid="2"] [data-details]',
    )!;
    opener.focus();
    fireEvent.click(opener);
  };

  test("The album of the current song opens", async () => {
    const { container } = await ready();
    openCurrent(container);

    choose("Blue");
    await send(
      start(["fake"]),
      answered("fake", { tracks: songs(2) }),
      complete,
    );

    expect(screen.queryByRole("dialog", { name: "Song details" })).toBeNull();
    expect(server.requests.at(-1)!.body).toMatchObject({
      source: "fake",
      type: "album",
      uri: "fake:album:Blue",
    });
    expect(title()).toBe("Blue");
    expect(inDialog().getByText("Title of fake:2")).toBeTruthy();
    expect(button("Add all to queue: Blue")).toBeTruthy();
    expect(searchDepth()).toBe(1);
  });

  test("An opened album and artist show their covers", async () => {
    const { container } = await ready();
    const image = () =>
      dialog().querySelector(".search-subject .cover img[src^='blob:fake:']");
    act(() => {
      covers.setState(
        Object.fromEntries(
          ["fake:album:Blue", "fake:artist:Bob"].map((uri) => [
            uri,
            { url: `blob:${uri}`, pixels: new Uint8ClampedArray(32 * 32 * 4) },
          ]),
        ),
      );
    });

    openCurrent(container);
    choose("Blue");
    expect(image()?.getAttribute("src")).toBe("blob:fake:album:Blue");
    act(closeSearch);
    await reached(0);
    openCurrent(container);
    choose("Bob");

    expect(image()?.getAttribute("src")).toBe("blob:fake:artist:Bob");
  });

  test("An artist of a queued song opens", async () => {
    const { container } = await ready();
    openQueued(container);

    choose("Dee");
    await send(
      start(["fake"]),
      answered("fake", { tracks: songs(1), albums: [album("Red")] }),
      complete,
    );

    expect(screen.queryByRole("dialog", { name: "Song details" })).toBeNull();
    expect(server.requests.at(-1)!.body).toMatchObject({
      source: "fake",
      type: "artist",
      uri: "FAKE:artist:Dee",
      name: "Dee",
    });
    expect(title()).toBe("Dee");
    expect(inDialog().getByText("Title of fake:1")).toBeTruthy();
    expect(button(/^Red/)).toBeTruthy();
  });

  test("An artist without an address is searched for", async () => {
    const { container } = await ready();
    open();
    submit("mua");
    await send(start(["fake"]), answered("fake"), complete);
    act(closeSearch);
    await reached(0);
    openCurrent(container);

    choose("Ann");
    await send(start(["fake"]), answered("fake"), complete);

    expect(server.requests.at(-1)!.path).toBe("search");
    expect(server.requests.at(-1)!.body).toMatchObject({ text: "Ann" });
    expect(field().value).toBe("Ann");
    press("Clear search");
    expect(button("mua")).toBeTruthy();
  });

  test("An album without an address is plain text", async () => {
    const { container } = await ready();

    openQueued(container);

    expect(within(details()).getByText("Red")).toBeTruthy();
    expect(inDetails("Red")).toBeNull();
    expect(inDetails("Cleo")).toBeTruthy();
  });

  test("An artist without an address is plain text in the popup", async () => {
    await ready();
    open();
    submit("mua");
    await send(
      start(["fake"]),
      answered("fake", {
        tracks: [
          track("fake:1", {
            artists: ["Ann", "Bob"],
            artistUris: [null, "fake:artist:Bob"],
          }),
        ],
      }),
      complete,
    );

    press(/^Title of fake:1/);

    expect(button("Bob")).toBeTruthy();
    expect(noButton("Ann")).toBeNull();
    expect(inDialog().getAllByRole("definition")[0]!.textContent).toBe(
      "AnnBob",
    );
  });

  test("A song in the results leads to its album", async () => {
    await ready();
    open();
    submit("mua");
    const values = { album: "Blue", albumUri: "fake:album:Blue" };
    await send(
      start(["fake"]),
      answered("fake", { tracks: [track("fake:1", values)] }),
      complete,
    );
    press(/^Title of fake:1/);

    press("Blue");
    expect(title()).toBe("Blue");
    await back(1);

    expect(inDialog().getByText("Title of fake:1")).toBeTruthy();
    expect(button("Blue")).toBeTruthy();
  });

  test("The field is ready for typing: a page from the details has the focus in the list", async () => {
    const { container } = await ready();
    openCurrent(container);

    choose("Blue");

    expect(document.activeElement).toBe(list());
  });

  test("A search for an artist from a phone has the focus in the list", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: query === "(pointer: coarse)",
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    const { container } = await ready();
    openCurrent(container);

    choose("Ann");

    expect(document.activeElement).toBe(list());
  });
});

describeTemplates("library", (show) => {
  async function ready() {
    const view = await show();
    act(() => {
      applyMessage(snapshot());
    });
    return view;
  }

  test("Browsing leads from the start page to an album and back", async () => {
    await ready();
    open();
    press("Browse folders");
    expect(server.requests.at(-1)!.body).toMatchObject({ type: "sources" });
    await sourcesListed();
    expect(title()).toBe("Folders");
    expect(headings()).toHaveLength(1);
    press("Files");
    await send(
      start(["Files"]),
      answered("Files", { folders: [folder("Jazz")] }),
      complete,
    );
    press("Jazz");
    await send(
      start(["Files"]),
      answered("Files", { albums: [album("Blue")] }),
      complete,
    );
    press(/^Blue/);
    await send(
      start(["Files"]),
      answered("Files", { tracks: [track("fake:1")] }),
      complete,
    );
    expect(title()).toBe("Blue");

    await back(4);
    expect(headings()[0]).toBe("Jazz");
    await back(3);
    expect(headings()[0]).toBe("Files");
    await back(2);
    expect(title()).toBe("Folders");
    expect(button("Local")).toBeTruthy();
    await back(1);
    expect(inDialog().queryByRole("button", { name: "Back" })).toBeNull();
    expect(button("Browse folders")).toBeTruthy();
    act(closeSearch);
    await reached(0);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(server.requests).toHaveLength(4);
  });

  test("Results lead to the folders and back", async () => {
    await ready();
    open();
    submit("mua");
    await send(
      start(["Files"]),
      answered("Files", {
        tracks: songs(8),
        artists: [artist("Ann")],
      }),
      complete,
    );
    press("Songs");
    list().scrollTop = 300;
    fireEvent.scroll(list());

    press("Browse folders");
    await sourcesListed();
    expect(list().scrollTop).toBe(0);
    await back(1);

    expect(list().scrollTop).toBe(300);
    expect(button("Songs").getAttribute("aria-pressed")).toBe("true");
    expect(inDialog().getByText("Title of fake:8")).toBeTruthy();
    expect(noButton("Ann")).toBeNull();
    expect(server.requests.map(({ path }) => path)).toEqual(["search", "open"]);
  });

  test("A search that found nothing offers the folders", async () => {
    await ready();
    open();
    submit("mua");
    await send(start(["Files"]), answered("Files"), complete);
    const rows = () =>
      [...list().querySelectorAll("[data-pick]")].map((row) => row.textContent);

    expect(said()).toContain("Nothing was found.");
    expect(rows()).toEqual(["Browse folders", "Playlists"]);

    submit("ann");
    await send(
      start(["Files"]),
      answered("Files", { tracks: [track("fake:1")] }),
      complete,
    );
    press("Artists");

    expect(inDialog().getByText("No artists here.")).toBeTruthy();
    expect(rows()).toEqual(["Browse folders", "Playlists"]);
    expect(
      inDialog()
        .getByText("No artists here.")
        .compareDocumentPosition(button("Browse folders")),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  test("Only a search offers the folders below its list", async () => {
    await ready();

    await jazz({ tracks: songs(2) });

    expect(noButton("Browse folders")).toBeNull();
  });

  test("grey rows stand in for the sources until all are listed", async () => {
    await ready();
    open();
    press("Browse folders");

    await send(
      start(["Files", "Local"]),
      answered("Files", { folders: [folder("Files")] }),
    );

    expect(noButton("Files")).toBeNull();
    expect(list().querySelector(".search-waiting")).not.toBeNull();
  });

  test("Without sources with folders the list says so", async () => {
    await ready();
    open();
    press("Browse folders");

    await send(start([]), complete);

    expect(said()).toContain("Nothing is listed here.");
    expect(inDialog().queryByRole("list")).toBeNull();
  });

  test("results that are opened again leave the focus in the field", async () => {
    await ready();
    open();
    submit("mua");
    await send(
      start(["Files"]),
      answered("Files", { tracks: songs(1) }),
      complete,
    );
    act(closeSearch);
    await reached(0);

    open();

    expect(document.activeElement).toBe(field());
  });

  test("an album without artists has two lines for its name", async () => {
    await ready();

    await jazz({ albums: [album("Blue", { artists: [] }), album("Red")] });

    const lines = (name: string) =>
      within(button(name)).getByText(/./).className;
    expect(lines("Blue")).toContain("line-clamp-2");
    expect(within(button(/^Red/)).getByText("Red").className).toContain(
      "truncate",
    );
  });

  const unknown = { artists: [], lengthMs: null };

  test("a song of a search says what it does not know", async () => {
    await ready();
    open();
    submit("mua");
    await send(
      start(["Files"]),
      answered("Files", { tracks: [track("fake:1", unknown)] }),
      complete,
    );

    press(/^Title of fake:1/);

    expect(inDialog().getByText("Unknown artist")).toBeTruthy();
    expect(inDialog().getByText(/^No length/)).toBeTruthy();
    // No artists to lead to.
    expect(inDialog().queryByRole("term")).toBeNull();
  });

  test("a song of a folder with a length but no artist says so", async () => {
    await ready();

    await jazz({ tracks: [track("fake:1", { artists: [] })] });

    expect(inDialog().getByText("Unknown artist")).toBeTruthy();
  });

  test("a song of a folder with an artist but no length says so", async () => {
    await ready();
    await jazz({ tracks: [track("fake:1", { lengthMs: null })] });

    press(/^Title of fake:1/);

    expect(inDialog().getByText(/^No length/)).toBeTruthy();
    expect(inDialog().getAllByText("Someone").length).toBeGreaterThan(0);
  });

  test("A link offers the folders below what it found", async () => {
    await ready();
    open();
    submit("fake:1");
    await send(
      start(["Files"], true),
      answered("Files", { tracks: [track("fake:1")] }),
      complete,
    );

    expect(button("Browse folders")).toBeTruthy();
  });

  test.each([
    ["answered", "done"],
    ["failed", "failed"],
    ["been stopped", null],
  ])("Browse folders does not move under a finger (%s)", async (_, status) => {
    await ready();
    open();
    submit("mua");
    await send(
      start(["Files", "Local"]),
      answered("Files", { tracks: [track("fake:1")] }),
    );
    expect(noButton("Browse folders")).toBeNull();
    expect(noButton("Playlists")).toBeNull();
    expect(list().lastElementChild!.className).toBe("search-waiting");

    if (status) await send(answered("Local", {}, status), complete);
    else press("Stop");

    expect(list().lastElementChild!.textContent).toBe(
      "Browse foldersPlaylists",
    );
  });

  test("The sources are listed anew every time", async () => {
    await ready();
    await browse();
    await back(1);

    press("Browse folders");
    await sourcesListed(["Local", "YouTube"]);

    expect(button("YouTube")).toBeTruthy();
    expect(noButton("Files")).toBeNull();
  });

  test("A folder whose source has gone is empty", async () => {
    await ready();
    await browse();
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response("{}", { status: 400 })),
    );

    press("Files");
    await act(() => settled());

    expect(said()).toContain("Nothing is listed here.");
  });

  test("A folder that failed can be tried again", async () => {
    await ready();
    await jazz({}, "failed");
    expect(said()).toContain("Files did not answer.");

    press("Try again");

    expect(server.requests.at(-1)!.body).toMatchObject({
      type: "folder",
      uri: "fake:folder:Jazz",
    });
  });

  test("An empty folder says so", async () => {
    await ready();

    await jazz({});

    expect(said()).toContain("Nothing is listed here.");
  });

  test("A cut folder says so", async () => {
    await ready();

    await jazz({
      folders: Array.from({ length: 2000 }, (_, i) => folder(String(i))),
      more: true,
    });

    expect(said()).toContain("Only the first 2000 entries are listed.");
  });

  test("Only what is known about a song is shown", async () => {
    await ready();
    const named = { artists: [], lengthMs: null };

    await jazz({
      tracks: [track("fake:1", named)],
      albums: [album("Blue", { artists: [] })],
    });
    press(/^Title of fake:1/);

    expect(inDialog().queryByText("Unknown artist")).toBeNull();
    expect(inDialog().queryByText(/^No length/)).toBeNull();
    expect(button(/^Blue/).textContent).toBe("Blue");
  });

  test("A folder with only songs is added as a whole", async () => {
    await ready();

    await jazz({ tracks: songs(12) });

    expect(facts()).toBe("Folder · 12 songs");
    press("Add all to queue: Jazz, 12 songs");
    expect(server.commands.map(({ path, body }) => [path, body])).toEqual([
      ["queue/add", { uri: "fake:folder:Jazz", at: "end", folder: true }],
    ]);
  });

  test("A folder with folders says that they are left out", async () => {
    await ready();

    await jazz({ tracks: songs(12), folders: [folder("A"), folder("B")] });

    expect(facts()).toBe("Folder · adds its 12 songs, not its folders");
    expect(
      button("Add all to queue: Jazz, its 12 songs, not its folders"),
    ).toBeTruthy();
  });

  test("A folder with 100 songs is added as a whole", async () => {
    await ready();

    await jazz({ tracks: songs(100) });

    expect(facts()).toBe("Folder · 100 songs");
    press("More for Jazz, 100 songs");
    expect(button("Play now: Jazz, 100 songs")).toBeTruthy();
  });

  test.each([
    ["more than 100 songs", { tracks: songs(101), tooMany: true }],
    ["songs and is cut", { tracks: songs(2), more: true, tooMany: true }],
  ])("A folder with too many songs says so (%s)", async (_, rows) => {
    await ready();

    await jazz(rows);

    expect(facts()).toBe("Folder · too many songs to add at once");
    expect(noButton(/Jazz/)).toBeNull();
    expect(button("Add to queue: Title of fake:1")).toBeTruthy();
  });

  test.each([
    ["Folder · 1 song", { tracks: songs(1) }],
    ["Folder", { folders: [folder("Sub")] }],
    ["Folder", {}],
  ])(
    "A folder with one song or none offers nothing for all (%s)",
    async (line, rows) => {
      await ready();

      await jazz(rows);

      expect(facts()).toBe(line);
      expect(noButton(/: Jazz/)).toBeNull();
    },
  );

  test("Results play next and now: a folder does nothing", async () => {
    await ready();
    await jazz({ folders: [folder("Sub")] });
    const row = button("Sub").closest("li")!;
    act(() => {
      row.focus();
    });
    const asked = server.requests.length;

    fireEvent.keyDown(row, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(row, { key: "Enter", ctrlKey: true });
    await act(settled);

    expect(server.commands).toEqual([]);
    expect(server.requests).toHaveLength(asked);
    expect(headings()[0]).toBe("Jazz");
  });

  test("`/` in an opened folder keeps the folder", async () => {
    await ready();
    await jazz({ tracks: songs(2) });

    fireEvent.keyDown(list(), { key: "/" });

    expect(document.activeElement).toBe(field());
    expect(headings()[0]).toBe("Jazz");
    fireEvent.keyDown(field(), { key: "Escape" });
    await reached(3);
    expect(headings()[0]).toBe("Files");
  });

  test("Every library page is readable and accessible", async () => {
    await ready();
    open();
    expect(await findAxeViolations(dialog())).toEqual([]);
    press("Browse folders");
    await sourcesListed();
    expect(await findAxeViolations(dialog())).toEqual([]);
    press("Files");
    await send(
      start(["Files"]),
      answered("Files", {
        folders: [folder("Jazz")],
        tracks: songs(2),
        artists: [artist("Ann")],
        albums: [album("Blue")],
      }),
      complete,
    );
    expect(await findAxeViolations(dialog())).toEqual([]);
    press(/^Blue/);
    await send(
      start(["Files"]),
      answered("Files", { tracks: songs(2) }),
      complete,
    );
    expect(await findAxeViolations(dialog())).toEqual([]);
  });
});
