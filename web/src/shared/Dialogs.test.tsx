import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { closeDialog, openDialog } from "../core/dialog";
import { applyMessage, type Entry, store } from "../core/store";
import {
  chooseTemplate,
  startTemplates,
  type TemplateModule,
} from "../core/template";
import { findAxeViolations } from "../test/axe";
import { entry, snapshot } from "../test/messages";
import { Dialogs } from "./Dialogs";

const module: TemplateModule = {
  default: () => null,
  Cover: () => <i data-testid="cover" />,
};
const loaded = () => Promise.resolve(module);

beforeEach(async () => {
  localStorage.clear();
  store.setState(store.getInitialState(), true);
  applyMessage(snapshot());
  await startTemplates({ pour: loaded, line: loaded });
});

afterEach(() => {
  closeDialog();
  vi.restoreAllMocks();
});

const open = (...dialog: Parameters<typeof openDialog>) => {
  const view = render(<Dialogs />);
  act(() => {
    openDialog(...dialog);
  });
  return view;
};

const row = (name: RegExp) => screen.getByRole("button", { name });

test("the dialog lists every look and marks the one in use", async () => {
  const { container } = open({ kind: "templates" });

  expect(screen.getByRole("dialog", { name: "Choose a look" })).toBeTruthy();
  expect(row(/^Pour/).getAttribute("aria-current")).toBe("true");
  expect(row(/^Pour/).textContent).toContain("In use");
  expect(row(/^Line/).getAttribute("aria-current")).toBeNull();
  expect(
    screen.getByText(
      "Only this device changes. Everyone shares the same queue.",
    ),
  ).toBeTruthy();
  expect(await findAxeViolations(container)).toEqual([]);

  fireEvent.click(row(/^Line/));

  await waitFor(() => {
    expect(row(/^Line/).getAttribute("aria-current")).toBe("true");
  });
  expect(row(/^Pour/).textContent).not.toContain("In use");
  fireEvent.click(row(/^Close$/));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a look that is loading says so, and the others can be chosen", async () => {
  await startTemplates({
    pour: loaded,
    line: () => new Promise<TemplateModule>(() => {}),
  });
  open({ kind: "templates" });

  fireEvent.click(row(/^Line/));

  expect(row(/^Line/).textContent).toContain("Loading…");
  expect(row(/^Pour/).hasAttribute("disabled")).toBe(false);
});

test("a look that could not be loaded is explained in its row", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await startTemplates({
    pour: loaded,
    line: () => Promise.reject(new Error("offline")),
  });
  const { container } = open({ kind: "templates" });

  await act(() => chooseTemplate("line"));

  expect(screen.getByRole("alert").textContent).toContain(
    "Line could not be loaded. Check your connection and choose it again.",
  );
  expect(row(/^Reload the page$/)).toBeTruthy();
  expect(await findAxeViolations(container)).toEqual([]);
});

const long = `${"A very long title ".repeat(20)}end`;
const song: Entry = entry(1, {
  title: long,
  artists: ["Ella", "Peggy"],
  album: "Duets",
  lengthMs: 3_661_000,
  uri: "fake:track/long",
});

const fields = () =>
  [...document.querySelectorAll("[data-field]")].map(
    ({ textContent }) => textContent,
  );

test("the song details show every field in full", async () => {
  const { container } = open({
    kind: "song",
    entry: song,
    streamTitle: "On the air",
  });

  expect(screen.getByRole("dialog", { name: "Song details" })).toBeTruthy();
  expect(fields()).toEqual([
    `Title: ${long}`,
    "On air: On the air",
    "Length: 1:01:01",
    // Separate buttons, without a comma.
    "Artists: EllaPeggy",
    "Album: Duets",
  ]);
  for (const name of ["Ella", "Peggy"]) {
    expect(screen.getByRole("button", { name })).toBeTruthy();
  }
  expect(screen.getByTestId("cover")).toBeTruthy();
  expect(screen.queryByText(song.uri)).toBeNull();
  expect(screen.getByRole("dialog").innerHTML).not.toMatch(/truncate|clamp/);
  expect(await findAxeViolations(container)).toEqual([]);
});

test("fields that are missing are left out of the details", () => {
  const bare = entry(1, { artists: [], album: null, lengthMs: null });

  open({ kind: "song", entry: bare, streamTitle: null });

  expect(fields()).toEqual(["Title: Song 1"]);
});

test("the details stay open when the track changes", () => {
  open({ kind: "song", entry: song, streamTitle: null });

  act(() => {
    applyMessage({
      type: "update",
      playback: {
        state: "playing",
        current: entry(2),
        positionMs: 0,
        streamTitle: null,
      },
    });
  });

  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(fields()[0]).toBe(`Title: ${long}`);
});

test("a dialog that the browser closes is forgotten", async () => {
  open({ kind: "templates" });
  const dialog = screen.getByRole<HTMLDialogElement>("dialog");

  // As Escape does.
  await act(async () => {
    dialog.close();
    await Promise.resolve();
  });

  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a dialog that React opens twice while developing stays", async () => {
  render(<Dialogs />, { reactStrictMode: true });
  await act(async () => {
    openDialog({ kind: "templates" });
    await Promise.resolve();
  });

  expect(screen.getByRole("dialog")).toBeTruthy();
});

test("the focus goes to the new look's control when the old one is gone", () => {
  const opener = () => {
    const button = document.createElement("button");
    button.dataset.opens = "templates";
    document.body.append(button);
    return button;
  };
  const old = opener();
  old.focus();
  open({ kind: "templates" });
  old.remove();
  const replacement = opener();

  act(closeDialog);

  expect(document.activeElement).toBe(replacement);
  replacement.remove();
});
