import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "./App";
import { closeDialog } from "./core/dialog";
import { applyMessage, store, useAppState } from "./core/store";
import { startTemplates } from "./core/template";
import { findAxeViolations } from "./test/axe";
import { entry, snapshot, state } from "./test/messages";

const song = entry(1, { title: "Black Coffee" });

function Broken(): never {
  throw new Error("this look cannot draw");
}

function Working() {
  const title = useAppState(({ player }) => player?.playback.current?.title);
  const queued = useAppState(({ player }) => player?.queue.length);
  return (
    <main>
      <h1>{title}</h1>
      <p>{queued} queued</p>
    </main>
  );
}

const loaders = {
  pour: () => Promise.resolve({ default: Broken, Cover: () => null }),
  line: () => Promise.resolve({ default: Working, Cover: () => null }),
};

beforeEach(() => {
  localStorage.clear();
  store.setState(store.getInitialState(), true);
  applyMessage(
    snapshot({
      state: state({
        playback: {
          state: "paused",
          current: song,
          positionMs: 0,
          streamTitle: null,
        },
        queue: [song, entry(2)],
      }),
    }),
  );
});

afterEach(() => {
  closeDialog();
  vi.restoreAllMocks();
});

test("a look that crashes can be replaced", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { container } = render(<App />);
  await act(() => startTemplates(loaders));

  expect(screen.getByRole("heading").textContent).toBe(
    "This look stopped working.",
  );
  expect(
    screen.getByRole("button", { name: "Choose another look" }).dataset.opens,
  ).toBe("templates");
  expect(screen.getByRole("button", { name: "Reload the page" })).toBeTruthy();
  expect(logged).toHaveBeenCalledTimes(1);
  expect(await findAxeViolations(container)).toEqual([]);

  fireEvent.click(screen.getByRole("button", { name: "Choose another look" }));
  fireEvent.click(screen.getByRole("button", { name: /^Line/ }));
  await screen.findByRole("heading", { name: "Black Coffee" });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));

  expect(screen.getByRole("heading").textContent).toBe("Black Coffee");
  expect(screen.getByText("2 queued")).toBeTruthy();
});
