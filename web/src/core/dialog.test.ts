import { act, renderHook } from "@testing-library/react";
import { expect, test } from "vitest";

import { closeDialog, openDialog, useDialog } from "./dialog";

test("one dialog is open at a time", () => {
  const { result } = renderHook(() => useDialog());
  expect(result.current).toBeNull();

  act(() => {
    openDialog({ kind: "templates" });
  });
  act(() => {
    openDialog({ kind: "search" });
  });
  expect(result.current).toEqual({ kind: "search" });

  act(closeDialog);
  expect(result.current).toBeNull();
});
