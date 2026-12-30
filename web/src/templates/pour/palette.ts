/**
 * The colours of a cover, as those of a recipe. Hue and strength come from the
 * cover, and the lightness is ours, so that every pair keeps its contrast. All
 * in OKLab.
 */
import { type Colours, fromOklab, toOklab } from "./schemes";

const SECTORS = 24;
/** Below this a pixel says nothing about the hue. */
const GREY = 0.03;
/** What grey counts for an ink, beside the chroma of a colour. */
const PLAIN = 0.04;
/** About 1% of the picture; fewer pixels are stray ones. */
const FEW = 10;

type Group = { colour: string; lab: number[]; count: number };
type Arrow = [number, number];

const length = ([x, y]: Arrow) => Math.hypot(x, y);
const angle = ([x, y]: Arrow) => Math.atan2(y, x);
const distance = (a: number[], b: number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const hex = (channels: number[]) =>
  `#${channels
    .map((value) => Math.round(value).toString(16).padStart(2, "0"))
    .join("")}`;

/** Pixels that are alike, by the upper three bits of r, g and b. */
function groupsOf(pixels: Uint8ClampedArray): Group[] {
  const sums = new Map<number, [number, number, number, number]>();
  for (let index = 0; index < pixels.length; index += 4) {
    const [r, g, b] = [pixels[index]!, pixels[index + 1]!, pixels[index + 2]!];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const sum = sums.get(key) ?? [0, 0, 0, 0];
    sums.set(key, [sum[0] + r, sum[1] + g, sum[2] + b, sum[3] + 1]);
  }
  return [...sums.values()].map(([r, g, b, count]) => {
    const colour = hex([r / count, g / count, b / count]);
    return { colour, lab: toOklab(colour), count };
  });
}

/** The two hues of the cover, and how strong the first one is, from 0 to 1. */
function huesOf(groups: Group[]) {
  const sectors = Array.from({ length: SECTORS }, (): Arrow => [0, 0]);
  for (const { lab, count } of groups) {
    const [, a, b] = lab as [number, number, number];
    const chroma = Math.hypot(a, b);
    const weight = count * Math.max(chroma - GREY, 0);
    if (weight === 0) continue;
    const turn = (Math.atan2(b, a) / (2 * Math.PI) + 1) % 1;
    const sector = sectors[Math.floor(turn * SECTORS) % SECTORS]!;
    sector[0] += (weight * a) / chroma;
    sector[1] += (weight * b) / chroma;
  }
  // Each with its two neighbours, so that a hue on a border counts as one.
  const arrows = sectors.map((_, index): Arrow => {
    const near = [-1, 0, 1].map(
      (step) => sectors[(index + step + SECTORS) % SECTORS]!,
    );
    return [
      near.reduce((sum, [x]) => sum + x, 0),
      near.reduce((sum, [, y]) => sum + y, 0),
    ];
  });
  const longest = (list: Arrow[]) =>
    list.reduce<Arrow>(
      (best, arrow) => (length(arrow) > length(best) ? arrow : best),
      [0, 0],
    );
  const main = longest(arrows);
  const apart = (arrow: Arrow) => {
    const turn = Math.abs(angle(arrow) - angle(main));
    return Math.min(turn, 2 * Math.PI - turn);
  };
  const other = longest(arrows.filter((arrow) => apart(arrow) > 1));
  const second = length(other) > length(main) / 10 ? other : main;
  return {
    main: angle(main),
    second: angle(second),
    strength: Math.min(length(main) / 1024 / 0.02, 1),
  };
}

/** The colour, with less chroma where a screen cannot show it. */
function shown(lightness: number, chroma: number, hue: number): string {
  for (let less = chroma; ; less -= 0.004) {
    const rest = Math.max(less, 0);
    const lab = [
      lightness,
      rest * Math.cos(hue),
      rest * Math.sin(hue),
    ] as const;
    const colour = fromOklab(...lab);
    // Cutting off what a screen cannot show would change the lightness.
    if (rest === 0 || distance(toOklab(colour), [...lab]) <= 0.006) {
      return colour;
    }
  }
}

/**
 * The colours of the cover itself. A colourful part counts for more than a grey
 * one of its size, because it is what somebody would name the cover by.
 */
function inksOf(
  groups: Group[],
  { ink, paper, tint, accent }: Omit<Colours, "inks">,
): Colours["inks"] {
  const weight = ({ lab }: Group) => PLAIN + Math.hypot(lab[1]!, lab[2]!);
  const best = (of: Group[], score: (group: Group) => number) =>
    of.reduce((found, group) => (score(group) > score(found) ? group : found));
  const large = groups.filter(({ count }) => count >= FEW);
  // A picture of nothing but small groups still has its colours.
  const enough = large.length > 0 ? large : groups;
  const taken = [best(enough, (group) => group.count * weight(group))];
  const nearest = (lab: number[]) =>
    Math.min(...taken.map((ink) => distance(ink.lab, lab)));
  while (taken.length < 4) {
    const others = enough.filter(({ lab }) => nearest(lab) >= 0.1);
    if (others.length === 0) break;
    const score = (group: Group) =>
      Math.sqrt(group.count) * weight(group) * nearest(group.lab);
    taken.push(best(others, score));
  }
  // So that a cover of one colour still gives a drawing.
  for (const colour of [tint, accent, ink, paper]) {
    const lab = toOklab(colour);
    if (taken.length < 4 && nearest(lab) >= 0.05) {
      taken.push({ colour, lab, count: 0 });
    }
  }
  const inks = taken.map(({ colour }) => colour);
  return [inks[0]!, inks[1] ?? ink, inks[2] ?? ink, inks[3] ?? ink];
}

/** `pixels` are those of the cover, small, as RGBA. */
export function paletteOf(pixels: Uint8ClampedArray): Colours {
  const groups = groupsOf(pixels);
  const { main, second, strength } = huesOf(groups);
  const colours = {
    ink: shown(0.31, 0.075 * strength, main),
    paper: shown(0.945, 0.03 * strength, main),
    tint: shown(0.885, 0.06 * strength, main),
    accent: shown(0.82, 0.15 * strength, second),
  };
  return { inks: inksOf(groups, colours), ...colours };
}
