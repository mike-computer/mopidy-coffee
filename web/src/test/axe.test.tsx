import { render } from "@testing-library/react";
import { expect, test } from "vitest";

import { findAxeViolations } from "./axe";

test("a button without a name is reported", async () => {
  const { container } = render(<button className="p-4" />);

  expect(await findAxeViolations(container)).toEqual([
    expect.stringMatching(/^button-name: .*<button/),
  ]);
});
