/** What every look's search popup shows and does. */
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { chooseTemplate } from "../core/template";
import { dismissNotice } from "../core/notice";
import { applyMessage, store } from "../core/store";
import { closeSearch, searchDepth } from "../core/search-page";
import { findAxeViolations } from "../test/axe";
import { describeTemplates } from "../test/contract";
import { entry, snapshot, state } from "../test/messages";
import {
  album,
  answered,
  artist,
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
  await closed();
  // A command that is never answered would hold back those of the next test.
  for (let index = 0; index < server.commands.length; index++) {
    await answer(index, 204);
  }
  act(dismissNotice);
  vi.unstubAllGlobals();
});

/** Until the browser has gone back, which takes a moment. */
const closed = () =>
  waitFor(() => {
    expect(searchDepth()).toBe(0);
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
/** What a screen reader is told. */
const said = () =>
  inDialog()
    .getAllByRole("status")
    .map((status) => status.textContent)
    .join(" | ");

function open() {
  const opener = screen.getAllByRole("button", {
    name: /^(Find a song|Search$)/,
  })[0]!;
  opener.focus();
  fireEvent.click(opener);
}

function type(text: string) {
  fireEvent.change(field(), { target: { value: text } });
}

function submit(text: string) {
  type(text);
  fireEvent.submit(field().form!);
}

const send = (index: number, ...lines: unknown[]) =>
  act(async () => {
    for (const line of lines) server.requests.at(index)!.send(line);
    await settled();
  });

/** The popup with the answer of two sources, "local" and "tube". */
async function searched(...lines: unknown[]) {
  open();
  submit("mua");
  await send(-1, start(["local", "tube"]), ...lines);
}

const answer = (index: number, status: number) =>
  act(async () => {
    server.commands[index]!.answer(status);
    await settled();
  });

const sent = () => server.commands.map(({ body }) => body);

/** The names of the headings of the lists. */
const headings = () =>
  inDialog()
    .queryAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);

const many = (count: number) =>
  Array.from({ length: count }, (_, i) => `local:${String(i + 1)}`);

const songs = (...uris: string[]) => ({
  tracks: uris.map((uri) => track(uri)),
});

describeTemplates("search", (show) => {
  async function ready() {
    const view = await show();
    act(() => {
      applyMessage(snapshot());
    });
    return view;
  }

  test("Before the first search the popup says what it can do", async () => {
    await ready();

    open();

    expect(
      inDialog().getByText(
        "Search all your music sources at once, or paste a link to a song, album or playlist.",
      ),
    ).toBeTruthy();
    expect(document.activeElement).toBe(field());
  });

  test("Typing does not search", async () => {
    await ready();
    await searched(answered("local", songs("local:1")));

    type("another");

    expect(server.requests).toHaveLength(1);
    expect(inDialog().getByText("Title of local:1")).toBeTruthy();
  });

  test("Every way of submitting searches", async () => {
    await ready();
    open();

    submit("one");
    expect(document.activeElement).toBe(list());
    await send(-1, start(["local"]), complete);
    type("two");
    fireEvent.click(button("Search"));
    expect(document.activeElement).toBe(list());
    await send(-1, start(["local"]), complete);
    fireEvent.click(button("Clear search"));
    expect(document.activeElement).toBe(field());
    fireEvent.click(button("one"));

    expect(document.activeElement).toBe(list());
    expect(server.requests.map(({ body }) => body["text"])).toEqual([
      "one",
      "two",
      "one",
    ]);
  });

  test("Clearing the field starts anew", async () => {
    await ready();
    await searched(answered("local", songs("local:1")), complete);

    fireEvent.click(button("Clear search"));

    expect(field().value).toBe("");
    expect(document.activeElement).toBe(field());
    expect(button("mua")).toBeTruthy();
    expect(inDialog().queryByText("Title of local:1")).toBeNull();
  });

  test("Recent searches can be cleared", async () => {
    await ready();
    await searched(complete);
    fireEvent.click(button("Clear search"));
    expect(inDialog().getByText("Recent searches")).toBeTruthy();

    fireEvent.click(button("Clear"));

    expect(inDialog().queryByText("Recent searches")).toBeNull();
  });

  test("Results are shown while another source is searching", async () => {
    await ready();
    await searched(answered("local", songs("local:1")));

    expect(
      inDialog().getByRole("heading", { name: "Songs · local" }),
    ).toBeTruthy();
    expect(inDialog().getByText("Title of local:1")).toBeTruthy();
    expect(said()).toContain("Searching tube…");
    fireEvent.click(button("Stop"));
    expect(server.requests[0]!.aborted).toBe(true);
    expect(said()).toContain("Stopped before tube answered.");
    expect(button("Try again")).toBeTruthy();
  });

  test("A search that finds nothing says so", async () => {
    await ready();
    await searched(answered("local"), answered("tube"), complete);

    expect(said()).toContain("Nothing was found.");

    submit("https://youtu.be/x");
    await send(-1, start([], true), complete);
    expect(said()).toContain("Nothing was found at this link.");
  });

  test("A search in which every source fails can be repeated", async () => {
    await ready();
    await searched(
      answered("local", {}, "failed"),
      answered("tube", {}, "timed_out"),
      complete,
    );

    expect(said()).toContain("local and tube did not answer.");
    fireEvent.click(button("Try again"));

    expect(server.requests[1]!.body["sources"]).toEqual(["local", "tube"]);
  });

  test("A search without a connection can be repeated", async () => {
    await ready();
    open();
    submit("mua");

    await act(async () => {
      server.requests[0]!.breakOff();
      await settled();
    });

    expect(said()).toContain("No connection to Mopidy Coffee.");
    expect(field().value).toBe("mua");
    fireEvent.click(button("Try again"));
    expect(server.requests).toHaveLength(2);
  });

  test("A text that cannot be searched is explained", async () => {
    await ready();
    open();
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response("{}", { status: 400 })),
    );

    submit("(");
    await act(() => settled());

    expect(said()).toContain("There is nothing to search for in this text.");
  });

  test("A running search finishes while the popup is closed", async () => {
    await ready();
    await searched(answered("local", songs("local:1")));
    act(closeSearch);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    await send(0, answered("tube", songs("tube:1")), complete);
    open();

    expect(inDialog().getByText("Title of tube:1")).toBeTruthy();
  });

  test("Reconnecting keeps the search", async () => {
    await ready();
    await searched(answered("local", songs("local:1")), complete);

    act(() => {
      store.setState({ connection: "reconnecting" });
    });

    expect(inDialog().getByText("Reconnecting…")).toBeTruthy();
    expect(inDialog().getByText("Title of local:1")).toBeTruthy();
    act(() => {
      store.setState({ connection: "open" });
    });
    expect(inDialog().queryByText("Reconnecting…")).toBeNull();
    expect(inDialog().getByText("Title of local:1")).toBeTruthy();
  });

  test("Blocked storage does not break the search", async () => {
    const refuse = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    await ready();
    const read = vi.spyOn(Storage.prototype, "getItem");
    const write = vi.spyOn(Storage.prototype, "setItem");
    read.mockImplementation(refuse);
    write.mockImplementation(refuse);

    await searched(answered("local", songs("local:1")), complete);

    expect(write).toHaveBeenCalled();
    expect(inDialog().getByText("Title of local:1")).toBeTruthy();
    read.mockRestore();
    write.mockRestore();
  });

  /** Both sources, one with a song, an artist and an album. */
  async function mixed() {
    await searched(
      answered("local", {
        ...songs("local:1"),
        artists: [artist("Muse", { uri: "local:artist:1" })],
        albums: [album("Absolution", { uri: "local:album:1" })],
      }),
      answered("tube", songs("tube:1")),
      complete,
    );
  }

  const sourceFilter = () =>
    inDialog().queryByRole<HTMLSelectElement>("combobox", {
      name: "Show results from",
    });
  const from = (value: string) => {
    fireEvent.change(sourceFilter()!, { target: { value } });
  };

  const choose = (name: string | RegExp) => {
    fireEvent.click(button(name));
  };

  test("Filtering asks nobody", async () => {
    await ready();
    await mixed();

    choose("Artists");

    expect(headings()).toEqual(["Artists · local"]);
    choose("Songs");
    expect(headings()).toEqual(["Songs · local", "Songs · tube"]);
    from("tube");
    expect(headings()).toEqual(["Songs · tube"]);
    choose("All");
    from("");
    expect(headings()).toHaveLength(4);
    expect(button("All").getAttribute("aria-pressed")).toBe("true");
    expect(server.requests).toHaveLength(1);
  });

  test("A long list can be shown whole", async () => {
    await ready();
    await searched(answered("local", songs(...many(23))), complete);
    const rows = () => inDialog().getAllByText(/^Title of local:/);
    expect(rows()).toHaveLength(5);

    const more = button("Show all 23 songs");
    more.focus();
    fireEvent.click(more);
    expect(rows()).toHaveLength(23);
    expect(document.activeElement).toBe(button("Show fewer songs"));
    choose("Show fewer songs");

    expect(rows()).toHaveLength(5);
    expect(document.activeElement).toBe(button("Show all 23 songs"));
  });

  test("A filter without results is explained", async () => {
    await ready();
    await searched(
      answered("local", songs("local:1")),
      answered("tube", songs("tube:1")),
      complete,
    );

    choose("Artists");
    expect(inDialog().getByText("No artists here.")).toBeTruthy();
    choose("Albums");
    expect(inDialog().getByText("No albums here.")).toBeTruthy();
  });

  test("a filter is not explained while its source is still asked", async () => {
    await ready();
    await searched(answered("local", songs("local:1")));

    from("tube");

    expect(inDialog().queryByText(/ here\.$/)).toBeNull();
  });

  test("Each source shows how it is doing", async () => {
    await ready();
    open();
    submit("mua");
    const filters = () => [...sourceFilter()!.options].map(({ text }) => text);
    await send(-1, {
      type: "start",
      link: false,
      sources: [
        ...["a", "b", "c", "d", "e"].map((id) => ({
          id,
          name: id,
          status: "searching",
        })),
        { id: "z", name: "z", status: "not_supported" },
      ],
    });
    await send(
      -1,
      answered("a", songs("a:1", "a:2")),
      answered("b"),
      answered("c", {}, "failed"),
      answered("d", {}, "timed_out"),
    );

    expect(filters()).toEqual([
      "All sources",
      "a: 2 found",
      "b: nothing",
      "c: failed",
      "d: too slow",
      "e: searching",
    ]);
    choose("Stop");
    expect(filters().at(-1)).toBe("e: stopped");
  });

  test("a single source has no source filter", async () => {
    await ready();
    open();
    submit("mua");
    await send(
      -1,
      start(["local"]),
      answered("local", songs("local:1")),
      complete,
    );

    expect(sourceFilter()).toBeNull();
  });

  test("an unfolded song says everything about itself", async () => {
    await ready();
    await searched(
      answered("local", {
        tracks: [
          track("local:1", { album: "Black Coffee" }),
          track("local:2", { lengthMs: null }),
        ],
      }),
      complete,
    );
    const row = button(/^Title of local:1/);
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(inDialog().queryByText("Black Coffee")).toBeNull();

    fireEvent.click(row);

    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(inDialog().getByText("Black Coffee")).toBeTruthy();
    expect(inDialog().queryByText("local:1")).toBeNull();
    expect(inDialog().queryByText(/^No length/)).toBeNull();
    fireEvent.click(button(/^Title of local:2/));
    expect(
      inDialog().getByText(
        "No length: a live stream, or an address that does not play.",
      ),
    ).toBeTruthy();
  });

  test("Going back returns to the same place", async () => {
    await ready();
    await mixed();
    from("local");
    choose(/^Absolution/);
    await send(-1, start(["local"]), answered("local", songs("x:1")), complete);
    expect(
      inDialog().getByRole("heading", { name: "Absolution" }),
    ).toBeTruthy();

    choose("Back");

    await waitFor(() => {
      expect(button(/^Absolution/)).toBeTruthy();
    });
    expect(sourceFilter()?.value).toBe("local");
    expect(server.requests).toHaveLength(2);
    expect(document.activeElement).toBe(list());
  });

  test("an artist and an album of the results open inside the search", async () => {
    await ready();
    await mixed();

    choose(/^Muse/);

    expect(server.requests[1]!.body).toMatchObject({
      source: "local",
      type: "artist",
      uri: "local:artist:1",
      name: "Muse",
    });
    expect(inDialog().getByText("Artist")).toBeTruthy();
    expect(sourceFilter()).toBeNull();
    await send(
      -1,
      start(["local"]),
      answered("local", {
        ...songs("local:7"),
        albums: [album("Origin", { artists: ["Muse", "Other"] })],
      }),
      complete,
    );
    expect(headings()).toEqual(["Muse", "Songs · local", "Albums · local"]);
    choose(/^Origin/);
    expect(inDialog().getByText("Album by Muse, Other")).toBeTruthy();
  });

  test("A whole album is added", async () => {
    await ready();
    await mixed();
    choose(/^Absolution/);
    await send(
      -1,
      start(["local"]),
      answered("local", songs("x:1", "x:2")),
      complete,
    );

    choose("Add all to queue: Absolution");

    await waitFor(() => {
      expect(sent()).toEqual([{ uri: "local:album:1", at: "end" }]);
    });
    expect(
      inDialog().queryByRole("button", { name: "Play now: Absolution" }),
    ).toBeNull();
    choose("More for Absolution");
    expect(button("Play now: Absolution")).toBeTruthy();
    expect(button("Play next: Absolution")).toBeTruthy();
  });

  test("a link to several songs is added as a whole, one song is not", async () => {
    await ready();
    open();
    submit("https://youtu.be/x");
    await send(
      -1,
      start(["tube"], true),
      answered("tube", songs("t:1")),
      complete,
    );
    expect(inDialog().queryByRole("button", { name: /this link$/ })).toBeNull();
    submit("https://youtube.com/playlist?list=y");
    await send(
      -1,
      start(["tube"], true),
      answered("tube", songs("t:1", "t:2")),
      complete,
    );
    expect(sourceFilter()).toBeNull();

    choose("More for this link");
    choose("Play now: this link");

    await waitFor(() => {
      expect(sent()).toEqual([
        { uri: "https://youtube.com/playlist?list=y", at: "now" },
      ]);
    });
  });

  test("Songs are added without losing the place", async () => {
    await ready();
    await searched(
      answered("local", songs("local:1", "local:2", "local:3")),
      complete,
    );
    const scrolls = vi.spyOn(Element.prototype, "scrollTo");

    const added = [];
    for (const [index, name] of [
      "Play now: Title of local:1",
      "Play next: Title of local:2",
      "Add to queue: Title of local:3",
    ].entries()) {
      const press = button(name);
      press.focus();
      fireEvent.click(press);
      await waitFor(() => {
        expect(server.commands).toHaveLength(index + 1);
      });
      expect(press.getAttribute("aria-busy")).toBe("true");
      await answer(index, 204);
      expect(press.getAttribute("aria-busy")).toBeNull();
      expect(document.activeElement).toBe(press);
      added.push(said());
    }

    expect(added[0]).toContain("Playing Title of local:1");
    expect(added[1]).toContain("Playing next: Title of local:2");
    expect(added[2]).toContain("Added to the queue: Title of local:3");
    expect(scrolls).not.toHaveBeenCalled();
    scrolls.mockRestore();
  });

  test("Past the queue only from an unfolded song", async () => {
    await ready();
    await searched(answered("local", songs("local:1")), complete);
    const row = button(/^Title of local:1/).closest("li")!;
    const names = [...row.querySelectorAll(".search-add")].map((add) =>
      add.getAttribute("aria-label"),
    );

    expect(names).toEqual([
      "Add to queue: Title of local:1",
      "Play next: Title of local:1",
      "Play now: Title of local:1",
    ]);
    // Hidden by the style sheet while the row is folded; see `web/layout/`.
    expect(button(/^Play next/).closest(".search-under")).not.toBeNull();
    expect(button(/^Play now/).closest(".search-under")).not.toBeNull();
    expect(button(/^Add to queue/).closest(".search-under")).toBeNull();
  });

  test('Past the queue with a whole album only after "More"', async () => {
    await ready();
    await mixed();
    choose(/^Absolution/);
    const jumps = () =>
      inDialog()
        .queryAllByRole("button", { name: /^Play (next|now): Absolution/ })
        .map((jump) => jump.getAttribute("aria-label"));

    expect(button("Add all to queue: Absolution")).toBeTruthy();
    expect(jumps()).toEqual([]);

    choose("More for Absolution");

    expect(jumps()).toEqual(["Play next: Absolution", "Play now: Absolution"]);
  });

  test("What is switched off is nowhere to be seen", async () => {
    document.documentElement.dataset["jumps"] = "next";
    try {
      await ready();
      await mixed();
      expect(
        inDialog().queryByRole("button", { name: /^Play now/ }),
      ).toBeNull();
      expect(button("Play next: Title of local:1")).toBeTruthy();

      document.documentElement.dataset["jumps"] = "";
      choose(/^Absolution/);
      await send(
        -1,
        start(["local"]),
        answered("local", songs("x:1", "x:2")),
        complete,
      );
      expect(button("Add all to queue: Absolution")).toBeTruthy();
      expect(inDialog().queryByRole("button", { name: /^More/ })).toBeNull();
      expect(inDialog().queryByRole("button", { name: /^Play/ })).toBeNull();
    } finally {
      document.documentElement.dataset["jumps"] = "now next";
    }
  });

  test("Quick presses keep their order", async () => {
    await ready();
    await searched(answered("local", songs("local:1", "local:2")), complete);

    choose("Add to queue: Title of local:1");
    choose("Add to queue: Title of local:2");
    await waitFor(() => {
      expect(server.commands).toHaveLength(1);
    });
    await answer(0, 204);

    expect(sent().map((body) => body["uri"])).toEqual(["local:1", "local:2"]);
  });

  test("Songs in the queue are marked live", async () => {
    await ready();
    await searched(answered("local", songs("fake:1")), complete);
    expect(inDialog().queryByText("In queue")).toBeNull();
    const playing = (current: number) =>
      snapshot({
        state: state({
          playback: {
            state: "playing",
            current: entry(current),
            positionMs: 0,
            streamTitle: null,
          },
          queue: [entry(1), entry(2)],
        }),
      });

    act(() => {
      applyMessage(playing(1));
    });
    expect(inDialog().getByText("In queue")).toBeTruthy();
    act(() => {
      applyMessage(playing(2));
    });

    expect(inDialog().queryByText("In queue")).toBeNull();
  });

  test("Play next is not offered in random mode", async () => {
    await ready();
    await searched(answered("local", songs("local:1")), complete);
    act(() => {
      applyMessage(
        snapshot({
          state: state({
            options: {
              repeat: false,
              random: true,
              single: false,
              consume: false,
            },
          }),
        }),
      );
    });

    const next = button("Play next: Title of local:1");
    expect(next.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(next);
    choose("Add to queue: Title of local:1");

    await waitFor(() => {
      expect(sent()).toEqual([{ uri: "local:1", at: "end" }]);
    });
  });

  test("A failed addition is explained in the popup", async () => {
    await ready();
    await searched(answered("local", songs("local:1")), complete);
    const scrolls = vi.spyOn(Element.prototype, "scrollTo");
    choose("Add to queue: Title of local:1");
    await waitFor(() => {
      expect(server.commands).toHaveLength(1);
    });

    await answer(0, 502);

    expect(inDialog().getByText("That did not work. Try again.")).toBeTruthy();
    expect(scrolls).not.toHaveBeenCalled();
    scrolls.mockRestore();
    choose("Add to queue: Title of local:1");
    await waitFor(() => {
      expect(server.commands).toHaveLength(2);
    });
  });

  test("A step can be undone while searching", async () => {
    await ready();
    const queue = [entry(1), entry(2)];
    act(() => {
      applyMessage(snapshot({ state: state({ queue }) }));
    });
    fireEvent.click(screen.getByRole("button", { name: "Remove Song 2" }));
    await act(async () => {
      server.commands[0]!.answer(200, { undo: "a-step" });
      await settled();
    });
    await searched(answered("local", songs("local:1")), complete);

    const undo = button("Undo");
    undo.focus();
    // A key press on a button is a click.
    fireEvent.click(undo);
    await answer(1, 204);

    expect(server.commands[1]!.path).toBe("queue/undo");
    expect(server.commands[1]!.body).toEqual({ undo: "a-step" });
    expect(inDialog().queryByRole("button", { name: "Undo" })).toBeNull();
    expect(document.activeElement).toBe(list());
  });

  test("Another look shows the same search", async () => {
    await ready();
    await mixed();
    choose("Songs");
    act(closeSearch);
    await closed();
    const other = document.documentElement.dataset["template"] === "pour";

    await act(() => chooseTemplate(other ? "line" : "pour"));
    open();

    expect(field().value).toBe("mua");
    expect(button("Songs").getAttribute("aria-pressed")).toBe("true");
    expect(headings()).toEqual(["Songs · local", "Songs · tube"]);
    expect(server.requests).toHaveLength(1);
  });

  test("Every state of the popup is accessible", async () => {
    await ready();
    open();
    expect(await findAxeViolations(dialog())).toEqual([]);
    submit("mua");
    expect(await findAxeViolations(dialog())).toEqual([]);
    await send(
      -1,
      start(["local", "tube"]),
      answered("local", songs("local:1")),
    );
    expect(await findAxeViolations(dialog())).toEqual([]);
    await send(-1, answered("tube", {}, "failed"), complete);
    expect(await findAxeViolations(dialog())).toEqual([]);
    fireEvent.click(button(/^Title of local:1/));
    expect(await findAxeViolations(dialog())).toEqual([]);
    submit("queen");
    await send(
      -1,
      start(["local"]),
      answered("local", { albums: [album("Jazz", { uri: "local:album:2" })] }),
      complete,
    );
    fireEvent.click(button(/^Jazz/));
    await send(-1, start(["local"]), answered("local", songs("x:1")), complete);
    expect(await findAxeViolations(dialog())).toEqual([]);
  });
});
