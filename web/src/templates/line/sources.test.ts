import { expect, test } from "vitest";

import { sourceOf } from "./sources";

test("known schemes get their colour", () => {
  expect(
    ["local:track:a", "file:///a", "spotify:track:a", "soundcloud:a"].map(
      (uri) => sourceOf(uri).line,
    ),
  ).toEqual([0, 0, 1, 3]);
  expect(sourceOf("youtube:video:a")).toEqual({
    name: "youtube",
    code: "YT",
    line: 2,
  });
});

test("yt and youtube agree", () => {
  const { line, code } = sourceOf("youtube:video:a");

  expect(sourceOf("yt:video:a")).toEqual({ name: "yt", line, code });
});

test("unknown schemes always get the same colour of the other four", () => {
  const lines = ["podcast:a", "tunein:a", "bandcamp:a", "http://x", "https://x"]
    .map((uri) => sourceOf(uri).line)
    .concat(sourceOf("podcast:another").line);

  expect(lines.every((line) => line >= 4 && line < 8)).toBe(true);
  expect(lines.at(-1)).toBe(lines[0]);
  expect(sourceOf("podcast:a").code).toBe("PO");
});

test("an address without a scheme still has a badge", () => {
  expect(sourceOf("").code).toBe("?");
});
