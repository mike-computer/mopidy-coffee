import { renderHook } from "@testing-library/react";
import { expect, test } from "vitest";

import { useRootColours } from "./use-root-colours";

const root = () => document.documentElement.style;
const theme = () =>
  [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')]
    .map((meta) => meta.content)
    .join();

test("the colours of a look are on the page while it is shown", () => {
  const { rerender, unmount } = renderHook(
    ({ ink }) => {
      useRootColours({ "--pour-ink": ink }, ink);
    },
    { initialProps: { ink: "#111111" } },
  );
  expect(root().getPropertyValue("--pour-ink")).toBe("#111111");
  expect(theme()).toBe("#111111");

  rerender({ ink: "#222222" });
  expect(root().getPropertyValue("--pour-ink")).toBe("#222222");
  expect(theme()).toBe("#222222");

  unmount();
  expect(root().getPropertyValue("--pour-ink")).toBe("");
  expect(theme()).toBe("");
});
