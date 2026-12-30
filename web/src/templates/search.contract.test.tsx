/** What every look's search popup shows and does. */
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { store } from "../core/store";
import { closeSearch, searchDepth } from "../core/search-page";
import { findAxeViolations } from "../test/axe";
import { describeTemplates } from "../test/contract";
import { snapshot } from "../test/messages";
import { applyMessage } from "../core/store";
import { answered, complete, fakeSources, start, track } from "../test/search";

let server: ReturnType<typeof fakeSources>;

beforeEach(() => {
  server = fakeSources();
});

afterEach(async () => {
  act(closeSearch);
  await closed();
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
  });
});
