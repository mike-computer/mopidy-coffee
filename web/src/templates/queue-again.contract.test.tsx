/** What the button of a played song does, in every look and with both settings. */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { applyMessage } from "../core/store";
import { findAxeViolations } from "../test/axe";
import { describeTemplates } from "../test/contract";
import { entry, snapshot, state } from "../test/messages";

/** Every command is answered at once. */
let sent: [path: string, body: unknown][] = [];

beforeEach(() => {
  sent = [];
  vi.stubGlobal("fetch", (url: URL, init: RequestInit) => {
    const path = url.pathname.replace("/api/", "");
    sent.push([path, JSON.parse(init.body as string)]);
    return Promise.resolve(Response.json({ undo: "a-step" }));
  });
});

afterEach(() => {
  document.documentElement.dataset["again"] = "add";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function serve(random = false): void {
  const queue = [1, 2, 3, 4].map((tlid) => entry(tlid));
  act(() => {
    applyMessage(
      snapshot({
        state: state({
          playback: {
            state: "playing",
            current: queue[2]!,
            positionMs: 0,
            streamTitle: null,
          },
          options: { ...state().options, random },
          queue,
        }),
      }),
    );
  });
}

const button = (name: string) => screen.getByRole("button", { name });
const press = async (name: string) => {
  fireEvent.click(button(name));
  // The answer to the command.
  await act(() => new Promise((resolve) => setTimeout(resolve)));
};

describeTemplates("a played song is played again", (show) => {
  test("the button of a played song adds it alone", async () => {
    const { container } = await show();
    serve();

    await press("Add to queue again: Song 1");

    expect(sent).toEqual([["queue/again", { tlid: 1 }]]);
    expect(screen.getByText("Song added again")).toBeTruthy();
    expect(button("Undo")).toBeTruthy();
    expect(button("Play Song 4")).toBeTruthy();
    expect(await findAxeViolations(container)).toEqual([]);
  });

  test("a double press adds one copy", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    await show();
    serve();

    fireEvent.click(button("Add to queue again: Song 1"));
    await press("Add to queue again: Song 1");
    await press("Add to queue again: Song 1");
    expect(sent).toHaveLength(1);

    // Another song at once, and later the same one: both are meant.
    await press("Add to queue again: Song 2");
    vi.advanceTimersByTime(600);
    await press("Add to queue again: Song 1");
    expect(sent.map(([, body]) => body)).toEqual([
      { tlid: 1 },
      { tlid: 2 },
      { tlid: 1 },
    ]);
  });

  test("the button of a played song goes back to it", async () => {
    document.documentElement.dataset["again"] = "jump";
    await show();
    serve();

    await press("Play Song 1");

    expect(sent).toEqual([["queue/play", { tlid: 1 }]]);
  });

  test("in random mode nothing is called played", async () => {
    await show();
    serve(true);

    await press("Play Song 1");

    expect(sent).toEqual([["queue/play", { tlid: 1 }]]);
  });

  test.each([
    ["add", "queue/again", "Play the song, or add a played one again"],
    ["jump", "queue/play", "Play the song"],
  ])("Enter adds a played song again: %s", async (setting, path, says) => {
    document.documentElement.dataset["again"] = setting;
    await show();
    serve();

    // Down picks the current song first.
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    expect(sent).toEqual([[path, { tlid: 2 }]]);

    fireEvent.keyDown(document.activeElement!, { key: "?" });
    expect(within(screen.getByRole("dialog")).getByText(says)).toBeTruthy();
  });
});
