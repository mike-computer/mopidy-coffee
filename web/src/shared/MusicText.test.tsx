import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { MusicText } from "./MusicText";

test("text of music takes its own direction and has no line breaks", () => {
  render(<MusicText text={"<b>one</b>\r\n\ntwo"} lines={2} />);

  const text = screen.getByText(/one/);
  expect(text.textContent).toBe("<b>one</b> two");
  expect(text.getAttribute("dir")).toBe("auto");
  expect(text.childElementCount).toBe(0);
});

test.each([
  [{ lines: 1 } as const, ["truncate", "music-line"]],
  [{ lines: 3 } as const, ["line-clamp-3", "music-clamp"]],
  [{ lines: 2, fit: true } as const, ["line-clamp-2", "music-fit"]],
])("text is shortened as asked (%o)", (props, classes) => {
  render(<MusicText text="Song" {...props} />);

  expect([...screen.getByText("Song").classList]).toEqual(
    expect.arrayContaining(classes),
  );
});

test("text without a number of lines is not shortened", () => {
  render(<MusicText text="Song" />);

  expect(screen.getByText("Song").className).not.toMatch(
    /truncate|clamp|music-/,
  );
});
