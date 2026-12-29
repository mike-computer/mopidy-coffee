import { expect, test } from "vitest";

import { contrast } from "../../test/contrast";
import { schemes } from "./schemes";

test("every colour pair in the tables has enough contrast", () => {
  expect(schemes).toHaveLength(8);
  const faint = schemes.flatMap(({ name, pairs }) =>
    pairs
      .filter(([front, back, needed]) => contrast(front, back) < needed)
      .map(([front, back]) => `${name}: ${front} on ${back}`),
  );
  expect(faint).toEqual([]);
});
