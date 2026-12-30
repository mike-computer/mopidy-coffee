import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { fakeSources } from "../test/search";
import { forgetSaid, useSaid } from "./notice";
import { SAVE, saveQueue } from "./playlists";
import { store } from "./store";

let server: ReturnType<typeof fakeSources>;

beforeEach(() => {
  store.setState(store.getInitialState(), true);
  forgetSaid();
  server = fakeSources();
});

afterEach(() => {
  forgetSaid();
  vi.unstubAllGlobals();
});

test.each([
  [204, "done", "Playlist saved"],
  [409, "taken", null],
  [502, "failed", null],
])(
  "saving the queue says so only if it did (%i)",
  async (status, result, text) => {
    const saving = saveQueue("Friday");
    await Promise.resolve();
    expect(store.getState().commands[SAVE]).toEqual({ status: "pending" });
    server.commands[0]!.answer(status);

    expect(await saving).toBe(result);
    expect(server.commands[0]!.path).toBe("playlists/save");
    expect(server.commands[0]!.body).toEqual({ name: "Friday" });
    expect(renderHook(() => useSaid()).result.current).toBe(text);
  },
);
