import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";

import { applyMessage, type AppStatus } from "../core/store";
import { findAxeViolations } from "../test/axe";
import { describeTemplates } from "../test/contract";
import { enter } from "../test/enter";
import { entry, snapshot, state } from "../test/messages";
import { type OddTrack, oddTracks } from "../test/odd-music";

/** A look may show a place twice, for other screens. */
const places = [
  "song",
  "progress",
  "transport",
  "volume",
  "queue-tools",
  "modes",
  "search",
  "notice",
];

/** A live state with this track as the current one. */
function live(
  current: OddTrack | null,
  { positionMs = 61_000, queue = current ? [current] : [] } = {},
): void {
  act(() => {
    applyMessage(
      snapshot({
        state: state({
          playback: {
            state: current ? "paused" : "stopped",
            current,
            positionMs,
            streamTitle: current?.streamTitle ?? null,
          },
          queue,
        }),
      }),
    );
  });
}

const slot = (container: Element, name: string) => {
  const found = container.querySelector<HTMLElement>(`[data-slot="${name}"]`);
  if (!found) throw new Error(`no place ${name}`);
  return found;
};

const slotText = (container: Element, name: string) =>
  container.querySelector(`[data-slot="${name}"]`)?.textContent ?? "";

const song = entry(1, {
  title: "Black Coffee",
  artists: ["Ella", "Peggy"],
  album: "Kitchen Radio",
  lengthMs: 213_000,
});

describeTemplates("the current track is shown", (show) => {
  test("the current track is shown with its position", async () => {
    const { container } = await show();
    live(song);

    const info = within(slot(container, "song"));
    expect(info.getByRole("heading", { name: "Black Coffee" })).toBeTruthy();
    expect(info.getByText("Ella, Peggy")).toBeTruthy();
    expect(info.getByText("Kitchen Radio")).toBeTruthy();
    const progress = within(slot(container, "progress"));
    expect(progress.getByText("1:01")).toBeTruthy();
    expect(progress.getByText("3:33")).toBeTruthy();
    expect(document.title).toContain("Black Coffee");
  });

  test("a track without metadata is still understandable", async () => {
    const { container } = await show();
    live(oddTracks["only an address"]!, { positionMs: 5_000 });

    const info = within(slot(container, "song"));
    expect(info.getByText("Unknown artist")).toBeTruthy();
    expect(slotText(container, "progress")).toBe("0:05");
    // A look may name the source, which is no part of the track's data.
    const words = slot(container, "song").cloneNode(true) as HTMLElement;
    words.querySelectorAll("[data-badge]").forEach((badge) => {
      badge.remove();
    });
    expect(words.textContent).toBe("track_0007_final_v2.mp3Unknown artist");
    expect(container.textContent).not.toMatch(/null|undefined|NaN/);
  });

  test("nothing is playing", async () => {
    const { container } = await show();
    live(null);

    expect(
      within(slot(container, "song")).getByText("Nothing is playing"),
    ).toBeTruthy();
    expect(within(slot(container, "song")).queryByRole("button")).toBeNull();
    expect(slotText(container, "progress")).toBe("");
    expect(document.title).toBe("Mopidy Coffee");
  });

  test("a live stream shows what is on air", async () => {
    const { container } = await show();
    const stream = oddTracks["a live stream"]!;
    live(stream, { positionMs: 9_000 });

    const info = within(slot(container, "song"));
    expect(info.getByRole("heading", { name: stream.title })).toBeTruthy();
    expect(info.getByText(stream.streamTitle!)).toBeTruthy();
    expect(info.queryByText("Unknown artist")).toBeNull();
    expect(slotText(container, "progress")).toBe("0:09");
  });

  test("a track without a title is named by its address", async () => {
    const { container } = await show();
    const track = oddTracks["only an address"]!;
    live(track);

    const title = within(slot(container, "song")).getByRole("heading", {
      name: track.title,
    });
    fireEvent.click(within(title).getByRole("button"));

    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(track.uri)).toBeTruthy();
  });

  test("the details have no technical data", async () => {
    const { container } = await show();
    live(song);

    fireEvent.click(within(slot(container, "song")).getAllByRole("button")[0]!);

    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector(".cover-tile")).not.toBeNull();
    for (const text of [
      "Black Coffee",
      "3:33",
      "Ella",
      "Peggy",
      "Kitchen Radio",
    ]) {
      expect(dialog.textContent).toContain(text);
    }
    expect(dialog.textContent).not.toContain(song.uri);
  });

  test("text from a source is never treated as markup", async () => {
    const { container } = await show();
    const track = oddTracks["HTML-like text"]!;
    live(track);

    expect(
      within(slot(container, "song")).getByRole("heading", {
        name: track.title,
      }),
    ).toBeTruthy();
    expect(container.querySelector("script, b, img[src=x]")).toBeNull();
  });

  test("the page is complete before any state is known", async () => {
    const { container } = await show();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Mopidy Coffee",
    );
    expect(
      within(slot(container, "notice")).getByRole("status").textContent,
    ).toBe("Connecting…");
    for (const name of places) {
      expect(container.querySelector(`[data-slot="${name}"]`)).not.toBeNull();
    }
    expect(screen.queryByText("Nothing is playing")).toBeNull();
    expect(screen.queryByText("The queue is empty")).toBeNull();
  });

  test("tapping a shortened title shows it in full", async () => {
    const { container } = await show();
    const track = oddTracks["very long"]!;
    live(track);

    const title = within(slot(container, "song")).getByRole("heading");
    fireEvent.click(within(title).getByRole("button"));

    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("heading", { name: "Song details" })).toBeTruthy();
    expect(dialog.getAllByText(track.title).length).toBeGreaterThan(0);
    expect(dialog.getAllByText(track.artists[0]!).length).toBeGreaterThan(0);
  });
});

describeTemplates("a template is self-contained", (show) => {
  test("every template has a place for each shared control", async () => {
    const { container } = await show();
    live(song);

    for (const name of places) {
      expect(container.querySelector(`[data-slot="${name}"]`)).not.toBeNull();
    }
    expect(
      screen.getByRole("button", { name: "Change look" }).dataset.opens,
    ).toBe("templates");
  });
});

describeTemplates("every template is accessible", (show) => {
  test.each(Object.keys(enter) as AppStatus[])(
    "every template passes the accessibility check: %s",
    async (status) => {
      const { container } = await show();
      act(enter[status]);
      expect(await findAxeViolations(container)).toEqual([]);
    },
  );

  test("every template passes the accessibility check: empty queue and dialogs", async () => {
    const { container } = await show();
    live(null);
    expect(await findAxeViolations(container)).toEqual([]);

    live(song);
    fireEvent.click(
      within(within(slot(container, "song")).getByRole("heading")).getByRole(
        "button",
      ),
    );
    expect(await findAxeViolations(document.body)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getByRole("button", { name: "Change look" }));
    expect(await findAxeViolations(document.body)).toEqual([]);
  });
});
