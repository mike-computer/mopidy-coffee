import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { App } from "./App";
import { findAxeViolations } from "./test/axe";

test("the placeholder page names the app", () => {
  render(<App />);

  expect(screen.getByRole("heading").textContent).toBe("Mopidy Coffee");
});

test("the placeholder page has no accessibility violations", async () => {
  const { container } = render(<App />);

  expect(await findAxeViolations(container)).toEqual([]);
});
