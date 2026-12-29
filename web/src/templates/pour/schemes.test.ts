import { expect, test } from "vitest";

import { contrast } from "../../test/contrast";
import { mix, recipes, schemes } from "./schemes";

test("every colour pair in the tables has enough contrast", () => {
  expect(schemes).toHaveLength(8);
  const tooLow = schemes.flatMap(({ name, pairs }) =>
    pairs
      .filter(([front, back, minimum]) => contrast(front, back) < minimum)
      .map(([front, back]) => `${name}: ${front} on ${back}`),
  );
  expect(tooLow).toEqual([]);
});

test("colours are mixed as CSS mixes them in oklab", () => {
  expect(mix("#000000", "#ffffff", 0.5)).toBe("#636363");
  expect(mix("#0a3a34", "#fbe8ec", 1)).toBe("#0a3a34");
  expect(recipes[0]!.variables["--pour-ink-soft"]).toMatch(/^#[0-9a-f]{6}$/);
});
