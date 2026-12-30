import { expect, test, vi } from "vitest";

import { drawing, ink, outline, poolOf } from "./marbling";

test("the same recipe gives the same drawing", () => {
  expect(ink(0)).toBe(ink(0));
  expect(outline(0)).toBe(outline(0));
  expect(ink(0)).not.toBe(ink(1));
  expect(outline(0).split(",")).toHaveLength(72);
});

test("each recipe is computed once", () => {
  const created = vi.spyOn(URL, "createObjectURL");

  const first = drawing(2);
  expect(drawing(2)).toBe(first);
  expect(drawing(3).url).not.toBe(first.url);

  // A round drawing for each of the two recipes.
  expect(created).toHaveBeenCalledTimes(2);
});

test("the background of the same inks keeps its address", () => {
  const revoked = vi.spyOn(URL, "revokeObjectURL");
  const inks = ["#000000", "#111111", "#222222", "#333333"] as const;

  const first = poolOf(0, [...inks]);

  revoked.mockClear();
  // As `StrictMode` does, which keeps what the first run has returned.
  expect(poolOf(0, [...inks])).toBe(first);
  expect(revoked).not.toHaveBeenCalled();
  const other = poolOf(0, ["#ffffff", "#111111", "#222222", "#333333"]);
  expect(other).not.toBe(first);
  expect(revoked.mock.calls).toEqual([[first]]);
  expect(ink(0, ["#abcdef", "#111111", "#222222", "#333333"])).toContain(
    "#abcdef",
  );
});
