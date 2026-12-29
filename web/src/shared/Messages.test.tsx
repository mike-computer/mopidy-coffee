import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { runCommand } from "../core/commands";
import { type AppStatus, store } from "../core/store";
import { findAxeViolations } from "../test/axe";
import { enter } from "../test/enter";
import { Messages } from "./Messages";

beforeEach(() => {
  store.setState(store.getInitialState(), true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const said = () => screen.getByRole("status").textContent;

/** Send a command that the server answers like this. */
async function fail(name: string, status: number, body: string | null = null) {
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(body, { status })));
  await act(() => runCommand(name, name));
}

test.each<[AppStatus, string]>([
  ["connecting", "Connecting…"],
  ["waiting", "Waiting for Mopidy…"],
  ["busy", "Mopidy is busy"],
  ["reconnecting", "Reconnecting…"],
  ["live", ""],
])("each connection problem is said in words (%s)", async (status, words) => {
  const { container } = render(<Messages />);
  const region = screen.getByRole("status");

  act(enter[status]);

  // One region that stays, so that screen readers announce what changes.
  expect(screen.getByRole("status")).toBe(region);
  expect(region.textContent).toBe(words);
  expect(screen.queryByRole("button")).toBeNull();
  expect(await findAxeViolations(container)).toEqual([]);
});

test.each([
  [500, null, "That did not work. Try again."],
  [504, '{"sent": false}', "Mopidy could not do that."],
  [504, '{"sent": true}', "No answer from Mopidy. It may still happen."],
])(
  "a failed command is explained until it is dismissed (%i %s)",
  async (status, body, words) => {
    enter.live();
    const { container } = render(<Messages />);

    await fail("play", status, body);
    expect(said()).toBe(words);
    expect(await findAxeViolations(container)).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(said()).toBe("");
    expect(screen.queryByRole("button")).toBeNull();
  },
);

test("the newest failed command is the one explained", async () => {
  enter.live();
  render(<Messages />);
  await fail("play", 500);
  await fail("skip", 504, '{"sent": false}');
  expect(said()).toBe("Mopidy could not do that.");

  await fail("play", 500);
  expect(said()).toBe("That did not work. Try again.");

  // Dismissing does not bring up an older failure.
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(said()).toBe("");
});

test("a connection problem is shown before a failed command", async () => {
  enter.live();
  render(<Messages />);
  await fail("play", 500);

  act(() => {
    store.setState({ connection: "reconnecting" });
  });
  expect(said()).toBe("Reconnecting…");
  expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();

  act(enter.live);
  expect(said()).toBe("That did not work. Try again.");
});

test("a message can offer an action", async () => {
  enter.live();
  const run = vi.fn();
  const { container } = render(<Messages action={{ label: "Undo", run }} />);

  fireEvent.click(screen.getByRole("button", { name: "Undo" }));

  expect(run).toHaveBeenCalledTimes(1);
  expect(await findAxeViolations(container)).toEqual([]);
});
