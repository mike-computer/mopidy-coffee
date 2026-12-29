import { expect, test, vi } from "vitest";

import { drawing, drawingSvg, outline } from "./marbling";

test("the same recipe gives the same drawing", () => {
  expect(drawingSvg(0)).toBe(drawingSvg(0));
  expect(outline(0)).toBe(outline(0));
  expect(drawingSvg(0)).not.toBe(drawingSvg(1));
  expect(outline(0).split(",")).toHaveLength(72);
});

test("each recipe is computed once", () => {
  const created = vi.spyOn(URL, "createObjectURL");

  const first = drawing(2);
  expect(drawing(2)).toBe(first);
  expect(drawing(3).url).not.toBe(first.url);

  expect(created).toHaveBeenCalledTimes(2);
});
