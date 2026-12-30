import { expect, test } from "vitest";

import { contrast } from "../../test/contrast";
import { paletteOf } from "./palette";
import { pairsOf, toOklab } from "./schemes";

type Rgb = [number, number, number];

/** A cover of 32 x 32 px: the first colour on this share of it. */
function cover(first: Rgb, second = first, share = 1): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(32 * 32 * 4);
  for (let index = 0; index < 32 * 32; index++) {
    const colour = index < share * 32 * 32 ? first : second;
    pixels.set([...colour, 255], index * 4);
  }
  return pixels;
}

const tooLow = (pixels: Uint8ClampedArray) =>
  pairsOf(paletteOf(pixels))
    .filter(([front, back, minimum]) => contrast(front, back) < minimum)
    .map(([front, back]) => `${front} on ${back}`);

const steps = [0, 16, 48, 96, 144, 192, 240, 255];
const strong: Rgb[] = [
  [255, 0, 0],
  [255, 128, 0],
  [255, 255, 0],
  [0, 255, 0],
  [0, 255, 255],
  [0, 0, 255],
  [128, 0, 255],
  [255, 0, 255],
  [255, 255, 255],
  [128, 128, 128],
  [40, 40, 40],
  [0, 0, 0],
];

test("Every cover gives enough contrast", () => {
  const plain = steps.flatMap((r) =>
    steps.flatMap((g) => steps.map((b) => cover([r, g, b]))),
  );
  const mixed = strong.flatMap((first) =>
    strong.flatMap((second) => [
      cover(first, second, 0.5),
      cover(first, second, 0.75),
    ]),
  );
  expect([plain.length, mixed.length]).toEqual([512, 288]);

  expect([...plain, ...mixed].flatMap(tooLow)).toEqual([]);
});

test("a white cover gives four different inks", () => {
  const { inks } = paletteOf(cover([255, 255, 255]));

  expect(new Set(inks).size).toBe(4);
  expect(inks[0]).toBe("#ffffff");
});

test("the inks are colours of the cover, the largest first", () => {
  const { inks } = paletteOf(cover([200, 0, 0], [0, 0, 200], 0.75));

  expect(inks.slice(0, 2)).toEqual(["#c80000", "#0000c8"]);
});

test("the hue is that of the cover, and a grey cover has none", () => {
  const red = paletteOf(cover([220, 20, 20]));
  const grey = paletteOf(cover([120, 120, 120]));
  const channels = (colour: string) =>
    [1, 3, 5].map((start) => parseInt(colour.slice(start, start + 2), 16));

  const [r, g, b] = channels(red.paper);
  expect(r).toBeGreaterThan(g!);
  expect(r).toBeGreaterThan(b!);
  expect(new Set(channels(grey.paper)).size).toBe(1);
});

test("the lightness stays ours where a screen cannot show the colour", () => {
  // A blue as light as the accent cannot be as strong as asked for.
  const { accent } = paletteOf(cover([0, 0, 255]));

  expect(toOklab(accent)[0]).toBeCloseTo(0.82, 2);
});
