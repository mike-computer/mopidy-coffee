/** Where every look shows a cover, and that the drawing is there without one. */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { covers } from "../core/covers";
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
  start,
  track,
} from "../test/search";

let server: ReturnType<typeof fakeSources>;

beforeEach(() => {
  server = fakeSources();
  covers.setState({}, true);
});

/** Until the browser has gone back, which takes a moment. */
const closed = () =>
  vi.waitFor(() => {
    expect(searchDepth()).toBe(0);
  });

afterEach(async () => {
  act(closeSearch);
  await closed();
  vi.unstubAllGlobals();
});

const current = entry(1, { title: "Now", album: "One" });
const queued = entry(2, { title: "Later", album: "Two" });
const found = ["local:1", "local:artist:1", "local:album:1"];

function live(playing = current): void {
  act(() => {
    applyMessage(
      snapshot({
        state: state({
          playback: {
            state: "paused",
            current: playing,
            positionMs: 0,
            streamTitle: null,
          },
          queue: [current, queued],
        }),
      }),
    );
  });
}

/** As the loading would, once the image of each address is there. */
function loaded(...uris: string[]): void {
  act(() => {
    covers.setState(
      Object.fromEntries(
        uris.map((uri) => [
          uri,
          { url: `blob:${uri}`, pixels: new Uint8ClampedArray(32 * 32 * 4) },
        ]),
      ),
    );
  });
}

function red() {
  const pixels = new Uint8ClampedArray(32 * 32 * 4);
  for (let index = 0; index < pixels.length; index += 4) {
    pixels.set([220, 20, 20, 255], index);
  }
  return { url: "blob:red", pixels };
}

async function search(): Promise<HTMLElement> {
  fireEvent.click(
    screen.getAllByRole("button", { name: /^(Find a song|Search$)/ })[0]!,
  );
  const popup = screen.getByRole("dialog", { name: "Search" });
  const field = within(popup).getByRole("textbox");
  fireEvent.change(field, { target: { value: "mua" } });
  fireEvent.submit(field.closest("form")!);
  await act(async () => {
    for (const line of [
      start(["local"]),
      answered("local", {
        tracks: [track("local:1", { title: "A song" })],
        artists: [artist("An artist", { uri: "local:artist:1" })],
        albums: [album("An album", { uri: "local:album:1" })],
      }),
      complete,
    ]) {
      server.requests.at(-1)!.send(line);
    }
    await new Promise((resolve) => setTimeout(resolve));
  });
  return popup;
}

/** The place of the cover beside this text, in the queue or in the results. */
const beside = (within_: ParentNode, text: string) => {
  const row = [...within_.querySelectorAll("li")].find((item) =>
    item.textContent.includes(text),
  );
  return row!.querySelector(".cover")!;
};
const player = () => document.querySelector(".pour-cover, .line-cover")!;
const images = (place: Element) =>
  [...place.querySelectorAll("img")].map((image) => image.getAttribute("src"));

describeTemplates("covers", (show, id) => {
  test("Covers are shown everywhere", async () => {
    const { container } = await show();
    live();
    loaded(current.uri, queued.uri, ...found);
    const popup = await search();

    expect(images(player())).toContain(`blob:${current.uri}`);
    expect(images(beside(container, "Later"))).toContain(`blob:${queued.uri}`);
    for (const [text, uri] of [
      ["A song", "local:1"],
      ["An artist", "local:artist:1"],
      ["An album", "local:album:1"],
    ] as const) {
      expect(images(beside(popup, text))).toContain(`blob:${uri}`);
    }
    expect(player().getAttribute("aria-hidden")).toBe("true");
    expect(await findAxeViolations(document.body)).toEqual([]);
  });

  test("The drawing stays without a cover", async () => {
    const { container } = await show();
    live();
    const drawing = () => player().firstElementChild!.outerHTML;
    const before = drawing();
    act(() => {
      covers.setState({ [current.uri]: null, [queued.uri]: null });
    });

    for (const place of [player(), beside(container, "Later")]) {
      expect(place.children).toHaveLength(1);
    }
    expect(drawing()).toBe(before);
    expect(await findAxeViolations(container)).toEqual([]);

    loaded(current.uri);
    // The drawing stays below the cover, so that nothing is empty meanwhile.
    expect(player().children).toHaveLength(2);
    expect(drawing()).toBe(before);
  });

  const colours = () => document.documentElement.style.cssText;

  /** Start a song, let its cover arrive, and give the colours from before. */
  async function coverArrives(): Promise<string> {
    await show();
    live();
    const drawn = colours();
    act(() => {
      covers.setState({ [current.uri]: red() });
    });
    return drawn;
  }

  test.runIf(id === "pour")(
    "Pour takes its colours from the cover",
    async () => {
      const drawn = await coverArrives();

      expect(colours()).not.toBe(drawn);
      // A song without a cover, of the same album and so with the same drawing.
      live(entry(3, { album: "One" }));
      expect(colours()).toBe(drawn);
    },
  );

  test.runIf(id === "line")(
    "Line keeps the colours of the sources",
    async () => {
      const drawn = await coverArrives();

      expect(colours()).toBe(drawn);
    },
  );
});
