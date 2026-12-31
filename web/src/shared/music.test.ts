import { expect, test } from "vitest";

import { entry } from "../test/messages";
import {
  addressBehind,
  artistsText,
  byLine,
  drawingIndex,
  titleSize,
} from "./music";

const a = (length: number) => "a".repeat(length);

test.each([
  // Total width: xl up to 10, l up to 18, m up to 34.
  [a(10), "xl"],
  [`${a(5)} ${a(5)}`, "l"],
  [`${a(9)} ${a(8)}`, "l"],
  [`${a(9)} ${a(9)}`, "m"],
  [`${a(16)} ${a(16)} a`, "s"],
  [`${a(16)} ${a(16)}`, "m"],
  [`${a(16)} ${a(17)}`, "s"],
  // Longest word: up to 10 in l, up to 16 in m.
  [`${a(10)} a`, "l"],
  [`${a(11)} a`, "m"],
  [a(16), "m"],
  [a(17), "s"],
  // A line break separates words like a space.
  [`${a(9)}\n${a(8)}`, "l"],
  // Capitals count 1.3.
  ["A".repeat(7), "xl"],
  ["A".repeat(8), "m"],
  ["Ỗ".normalize("NFD").repeat(7), "xl"],
  // Wide characters and emoji count 2, however many code points they have.
  ["月".repeat(5), "xl"],
  ["月".repeat(6), "m"],
  ["밤".repeat(8), "m"],
  ["ス".repeat(9), "s"],
  ["🎵".repeat(5), "xl"],
  ["👨‍👩‍👧‍👦".repeat(5), "xl"],
  ["☕️".repeat(6), "m"],
])("the size of %j is %s", (title, size) => {
  expect(titleSize(title)).toBe(size);
});

const song = entry(1, { artists: ["Ella", "Peggy"], album: "Duets" });

test("the by-line names the artists and the album", () => {
  expect(byLine(song, null)).toEqual({
    artists: "Ella, Peggy",
    album: "Duets",
  });
});

test("a stream title takes the place of artists and album", () => {
  expect(byLine(song, "Artist - Song")).toEqual({
    artists: "Artist - Song",
    album: null,
  });
});

test("a track without artists says so", () => {
  const unknown = entry(1, { artists: [] });

  expect(artistsText(unknown)).toBe("Unknown artist");
  expect(byLine(unknown, null)).toEqual({
    artists: "Unknown artist",
    album: null,
  });
});

test("tracks of one album get the same drawing", () => {
  const first = entry(1, { album: "Kind of Blue" });
  const second = entry(2, { album: "Kind of Blue" });
  const decomposed = entry(3, { album: "Tình ca".normalize("NFD") });
  const composed = entry(4, { album: "Tình ca".normalize("NFC") });

  expect(drawingIndex(first, 8)).toBe(drawingIndex(second, 8));
  expect(drawingIndex(composed, 1000)).toBe(drawingIndex(decomposed, 1000));
  // The same in every browser and after every release.
  expect(drawingIndex(first, 1000)).toBe(drawingIndex(second, 1000));
  expect(drawingIndex(entry(5, { album: "a" }), 2 ** 32)).toBe(0xe40c292c);
});

test("different albums get different drawings", () => {
  const albums = Array.from({ length: 20 }, (_, i) =>
    entry(i, { album: `Album ${String(i)}` }),
  );
  const drawings = new Set(albums.map((track) => drawingIndex(track, 8)));

  expect(drawings.size).toBeGreaterThanOrEqual(4);
});

test("tracks without an album are told apart by their address", () => {
  const drawings = new Set(
    Array.from({ length: 20 }, (_, i) => drawingIndex(entry(i), 8)),
  );

  expect(drawings.size).toBeGreaterThanOrEqual(4);
  expect(drawingIndex(entry(1), 1000)).toBe(
    drawingIndex(entry(2, { uri: "fake:1" }), 1000),
  );
});

test.each([
  ["a b.mp3", "file:///music/a%20b.mp3", true],
  ["100%.mp3", "file:///music/100%.mp3", true],
  ["Blue", "local:track:jazz/blue.mp3", false],
  // Shown as the title already.
  ["youtube:video:x", "youtube:video:x", false],
])("the address behind the title %s", (title, uri, shown) => {
  expect(addressBehind({ title, uri })).toBe(shown ? uri : null);
});
