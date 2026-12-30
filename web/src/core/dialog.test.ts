import { act, renderHook } from "@testing-library/react";
import { expect, test } from "vitest";

import { entry } from "../test/messages";
import { closeDialog, openDialog, useDialog } from "./dialog";

test("one dialog is open at a time", () => {
  const { result } = renderHook(() => useDialog());
  expect(result.current).toBeNull();

  act(() => {
    openDialog({ kind: "templates" });
  });
  act(() => {
    openDialog({ kind: "song", entry: entry(1), streamTitle: null });
  });
  expect(result.current?.kind).toBe("song");

  act(closeDialog);
  expect(result.current).toBeNull();
});
