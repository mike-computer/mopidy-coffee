/** How every look finds, opens, adds and saves stored playlists. */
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
import { findAxeViolations } from "../test/axe";
import { entry, snapshot, state } from "../test/messages";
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

const nameField = () =>
  inDialog().getByRole<HTMLInputElement>("textbox", {
    name: "Name of the new playlist",
  });
/** The line above that field. */
const line = () =>
  dialog().querySelector(".search-save [role=status]")?.textContent;
const queue = (...tlids: number[]) => {
  act(() => {
    applyMessage(
      snapshot({ state: state({ queue: tlids.map((id) => entry(id)) }) }),
    );
  });
};

function type(name: string) {
  nameField().focus();
  fireEvent.change(nameField(), { target: { value: name } });
}

/** As Enter in the field does. */
async function enter() {
  fireEvent.submit(nameField().form!);
  await act(settled);
}

/** As a tap on the button does, which some browsers do not focus. */
const tapSave = () =>
  act(async () => {
    button("Save").focus();
    press("Save");
    await settled();
  });

const answer = (status: number, json?: unknown) =>
  act(async () => {
    server.commands.at(-1)!.answer(status, json);
    await settled();
  });

describeTemplates("saving the queue", (show) => {
  async function ready(...names: string[]) {
    const view = await show();
    queue(1, 2);
    await playlists(...names);
    return view;
  }

  test("The list of playlists has a form", async () => {
    await ready();

    expect(line()).toBe("Save the queue as a playlist");
    expect(nameField().value).toBe("");
    expect(nameField().maxLength).toBe(60);
    expect(nameField().getAttribute("autocomplete")).toBe("off");
    expect(nameField().getAttribute("enterkeyhint")).toBe("done");
    // The page is not left, as a browser would do for a form by itself.
    expect(fireEvent.submit(nameField().form!)).toBe(false);
    expect(button("Save").getAttribute("aria-disabled")).toBeNull();
  });

  test("The form stands above the list while it loads and after it failed", async () => {
    await show();
    queue(1);
    open();
    press("Playlists");
    expect(nameField()).toBeTruthy();

    await send(start(["m3u"]), answered("m3u", {}, "failed"), complete);

    expect(nameField()).toBeTruthy();
    expect(said()).toContain("m3u did not answer.");
  });

  test.each([
    ["Enter", enter],
    ["Save", tapSave],
  ])("The queue is saved from the page (%s)", async (_, save) => {
    await ready("Monday");
    list().scrollTop = 40;
    type("Friday");

    await save();
    expect(server.commands.map(({ path, body }) => [path, body])).toEqual([
      ["playlists/save", { name: "Friday" }],
    ]);
    await answer(204);

    expect(said()).toContain("Playlist saved");
    expect(nameField().value).toBe("");
    expect(document.activeElement).toBe(list());
    expect(server.requests).toHaveLength(2);
    expect(server.requests.at(-1)!.body).toMatchObject({ type: "playlists" });
    // The old list stays until the new one is there.
    expect(button(/^Monday/)).toBeTruthy();
    expect(list().scrollTop).toBe(40);
    await listed("Friday", "Monday");
    expect(button(/^Friday/)).toBeTruthy();
  });

  test("A taken name can be changed at once", async () => {
    await ready("Friday");
    type("Friday");

    await tapSave();
    await answer(409, { code: "name_taken", message: "no" });

    expect(line()).toBe("This name is taken. Choose another.");
    expect(document.activeElement).toBe(nameField());
    expect(nameField().selectionStart).toBe(0);
    expect(nameField().selectionEnd).toBe(6);
    expect(noButton("Dismiss")).toBeNull();
    expect(server.requests).toHaveLength(1);
    fireEvent.change(nameField(), { target: { value: "Friday 2" } });
    expect(line()).toBe("Save the queue as a playlist");
    await enter();
    await answer(409, { code: "name_taken", message: "no" });
    queue();
    // There is nothing to save under any name.
    expect(line()).toBe("The queue is empty: nothing to save.");
  });

  test.each([
    [502, { code: "mopidy_error" }, "That did not work. Try again."],
    [504, { sent: true }, "No answer from Mopidy. It may still happen."],
  ])("A failed save keeps the name (%i)", async (status, body, notice) => {
    await ready();
    type("Friday");

    await enter();
    await answer(status, body);

    expect(said()).toContain(notice);
    expect(document.activeElement).toBe(list());
    expect(nameField().value).toBe("Friday");
    expect(server.requests).toHaveLength(1);
  });

  test("An empty queue cannot be saved from the page", async () => {
    await ready();
    type("Friday");

    queue();

    expect(line()).toBe("The queue is empty: nothing to save.");
    expect(button("Save").getAttribute("aria-disabled")).toBe("true");
    await tapSave();
    await enter();
    expect(server.commands).toEqual([]);
    expect(nameField().value).toBe("Friday");
  });

  test.each(["", "   "])(
    "Save without a name asks for one (%j)",
    async (name) => {
      await ready();
      fireEvent.change(nameField(), { target: { value: name } });

      await tapSave();

      expect(server.commands).toEqual([]);
      expect(document.activeElement).toBe(nameField());
    },
  );

  test("A slow save is sent once", async () => {
    await ready();
    type("Friday");

    await tapSave();
    expect(button("Save").getAttribute("aria-busy")).toBe("true");
    await tapSave();
    await enter();

    expect(server.commands).toHaveLength(1);
    await answer(204);
    expect(button("Save").getAttribute("aria-busy")).toBeNull();
  });

  test.each([204, 409, 502])(
    "A late answer does not take the focus: on a playlist (%i)",
    async (status) => {
      await ready("Monday");
      type("Friday");
      await enter();
      act(() => {
        button(/^Monday/).focus();
      });

      await answer(status);

      expect(document.activeElement).toBe(button(/^Monday/));
    },
  );

  test.each([204, 409, 502])(
    "A late answer does not take the focus: in an opened one (%i)",
    async (status) => {
      await ready("Monday");
      type("Friday");
      await enter();
      press(/^Monday/);
      await reached(3);
      await send(
        start(["m3u"]),
        answered("m3u", { tracks: songs(2) }),
        complete,
      );
      act(() => {
        button("Back").focus();
      });
      const before = server.requests.length;

      await answer(status);

      expect(document.activeElement).toBe(button("Back"));
      // Another request now would replace the one for what is opened.
      expect(server.requests).toHaveLength(before);
      await back(2);
      // The list is asked for again when it is shown, only if it changed.
      const asked = server.requests.slice(before).map(({ body }) => body);
      expect(asked.map((body) => body["type"])).toEqual(
        status === 204 ? ["playlists"] : [],
      );
    },
  );

  test("A late answer does not take the focus: the opened one loads", async () => {
    await ready("Monday");
    type("Friday");
    await enter();
    press(/^Monday/);
    await reached(3);
    const before = server.requests.length;

    await answer(204);
    await send(start(["m3u"]), answered("m3u", { tracks: songs(2) }), complete);

    expect(server.requests).toHaveLength(before);
    expect(facts()).toBe("Playlist · 2 songs");
    await back(2);
    expect(server.requests.at(-1)!.body).toMatchObject({ type: "playlists" });
    // Once: not again each time the list comes into sight.
    await listed("Friday", "Monday");
    press(/^Monday/);
    await reached(3);
    await send(start(["m3u"]), answered("m3u", {}), complete);
    const asked = server.requests.length;
    await back(2);
    expect(server.requests).toHaveLength(asked);
  });

  test("Typing a name is not a shortcut", async () => {
    await ready("Monday", "Tuesday");
    act(() => {
      nameField().focus();
    });

    const passed = Array.from("1 / 2 -").map((name) => key(name));
    fireEvent.change(nameField(), { target: { value: "1 / 2 -" } });
    await act(settled);

    expect(passed).not.toContain(false);
    expect(document.activeElement).toBe(nameField());
    expect(nameField().value).toBe("1 / 2 -");
    expect(server.commands).toEqual([]);
    key("ArrowDown");
    expect(focused()).toContain("Monday");
    act(() => {
      nameField().focus();
    });
    key("Escape");
    await reached(1);
    expect(rows()).toEqual(["Browse folders", "Playlists"]);
  });

  test("Every playlist page is readable and accessible", async () => {
    const { baseElement } = await ready("Friday");
    expect(await findAxeViolations(baseElement)).toEqual([]);

    type("Friday");
    await enter();
    await answer(409);
    expect(await findAxeViolations(baseElement)).toEqual([]);

    queue();
    expect(await findAxeViolations(baseElement)).toEqual([]);

    press(/^Friday/);
    await send(
      start(["m3u"]),
      answered("m3u", { tracks: songs(2), more: true }),
      complete,
    );
    expect(await findAxeViolations(baseElement)).toEqual([]);
  });
});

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
  });

  test("A playlist is found and added", async () => {
    await ready();

    await opened({ tracks: songs(12) });

    expect(title()).toBe("Friday");
    expect(facts()).toBe("Playlist · 12 songs");
    expect(noButton("Save")).toBeNull();
    expect(said()).toContain("12 songs");
    press("More for Friday, 12 songs");
    expect(button("Play now: Friday, 12 songs")).toBeTruthy();
    expect(button("Play next: Friday, 12 songs")).toBeTruthy();
    await act(async () => {
      press("Add all to queue: Friday, 12 songs");
      await settled();
    });
    expect(server.commands.map(({ path, body }) => [path, body])).toEqual([
      ["queue/add", { uri: "m3u:Friday", at: "end", playlist: true }],
    ]);
  });

  test("A cut playlist says what adding takes", async () => {
    await ready();

    await opened({ tracks: songs(500), more: true });

    expect(said()).toContain("Only the first 500 songs are listed.");
    expect(facts()).toBe("Playlist · adds its first 500 songs");
    expect(
      button("Add all to queue: Friday, its first 500 songs"),
    ).toBeTruthy();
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
      expect(noButton(/^Add all to queue: Friday/)).toBeNull();
    },
  );

  test("A playlist is opened with the keys, which play nothing of it", async () => {
    await ready();
    await playlists("Friday");

    key("ArrowDown");
    expect(focused()).toContain("Friday");
    // Shift+Enter plays next, Ctrl or Cmd+Enter now: a song, not a playlist.
    for (const modifier of ["shiftKey", "ctrlKey", "metaKey"]) {
      fireEvent.keyDown(document.activeElement!, {
        key: "Enter",
        [modifier]: true,
      });
    }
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
