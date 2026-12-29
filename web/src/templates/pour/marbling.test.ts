import { expect, test, vi } from "vitest";

import { drawing, ink, outline } from "./marbling";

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

  // A round drawing and a background for each of the two recipes.
  expect(created).toHaveBeenCalledTimes(4);
});
