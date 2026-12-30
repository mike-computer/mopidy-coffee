/**
 * The ink, after the concept's `pool.js`. The maths is real paper marbling: a
 * drop of radius r landing at C pushes every point P away to
 *   P' = C + (P - C) * sqrt(1 + r² / |P - C|²)
 * which keeps every ink's area, so later drops squeeze earlier ones into thin
 * veins. A drawing is the outlines of all drops, pushed forwards like that.
 */
import { type Colours, recipes } from "./schemes";

/** Points per drop. Fewer lose detail; more only make the drawing bigger. */
const POINTS = 72;
/** Half the width of the pool that a round drawing shows. */
const VIEW = 0.44;
/** The same for the background: the whole bath, as far as ink was poured. */
const BATH = 1;

type Point = [number, number];
type Drop = { x: number; y: number; r: number; ink: number };

const recipeAt = (index: number) => recipes[index] ?? recipes[0]!;

/** A small seeded generator, so that every device draws the same. */
function random(seed: number): () => number {
  let state = seed * 7919;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What is done to the bath, in order: drops, then combs and curls. */
function steps(index: number) {
  const { seed, style } = recipeAt(index);
  const rand = random(seed);
  const between = (from: number, to: number) => from + (to - from) * rand();
  // Pour in rings: each spot takes several inks in turn.
  const drops: Drop[] = [];
  const outer: Point[] = [
    [0.08, -0.84],
    [-0.06, 0.82],
    [-0.84, 0.05],
    [0.84, -0.08],
  ];
  const inner: Point[] = [];
  const count = style === "rings" ? 4 : 5;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + between(-0.4, 0.4) + seed;
    const distance = between(0.26, 0.5);
    inner.push([Math.cos(angle) * distance * 0.85, Math.sin(angle) * distance]);
  }
  const spot = (
    [x, y]: Point,
    i: number,
    rounds: number,
    r: number,
    wander: number,
  ) => {
    for (let k = 0; k < rounds; k++) {
      drops.push({
        x: x + between(-wander, wander),
        y: y + between(-wander, wander),
        r: r * between(0.85, 1.15) * (1 - k * 0.09),
        ink: (1 + (i % 3) + k) % 4,
      });
    }
  };
  if (style === "rings") {
    outer.forEach((p, i) => {
      spot(p, i, 3, 0.27, 0.03);
    });
    inner.forEach((p, i) => {
      spot(p, i + 1, 6, 0.215, 0.03);
    });
  } else {
    const wander = style === "swirl" ? 0.07 : 0.05;
    for (let half = 0; half < 2; half++) {
      outer.forEach((p, i) => {
        spot(p, i + half * 2, 2, 0.21, wander);
      });
      inner.forEach((p, i) => {
        spot(p, i + half * 2, 2, 0.19, wander);
      });
    }
  }
  /** Axis, how far, how often, from where. */
  const shears = {
    swirl: [
      [0, 0.1, 3.1, 0.4],
      [1, 0.07, 4.3, 1.2],
    ],
    rings: [
      [0, 0.05, 2.6, 0.2],
      [1, 0.05, 3.4, 2.0],
    ],
    waves: [
      [0, 0.09, 9.5, 0.0],
      [1, 0.14, 3.0, 0.7],
    ],
    comb: [
      [1, 0.12, 15.0, 0.0],
      [0, 0.07, 6.0, 0.9],
    ],
  }[style] as [number, number, number, number][];
  const turn = style === "swirl" ? 2.6 : style === "rings" ? 1.0 : 0.6;
  const curls = [
    {
      x: between(-0.2, 0.0),
      y: between(-0.42, -0.2),
      angle: turn,
      size: 0.34,
    },
    { x: between(0.05, 0.25), y: between(0.1, 0.36), angle: -turn, size: 0.3 },
  ];
  return { drops, shears, curls };
}

/** Drop points that landed on each other, then curve through the midpoints. */
function smooth(raw: Point[]): string {
  const points = raw.filter((p, i) => {
    const before = raw.at(i - 1)!;
    return Math.hypot(p[0] - before[0], p[1] - before[1]) > 0.25;
  });
  if (points.length < 3) return "";
  const f = (value: number) => value.toFixed(1);
  const middle = (a: Point, b: Point) =>
    `${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2)}`;
  const curves = points.map((p, i) => {
    const next = points[(i + 1) % points.length]!;
    return `Q${f(p[0])} ${f(p[1])} ${middle(p, next)}`;
  });
  return `M${middle(points.at(-1)!, points[0]!)}${curves.join("")}Z`;
}

/** The bath and the outlines of its ink, in units of a round drawing. */
export function ink(
  index: number,
  inks: Colours["inks"] = recipeAt(index).inks,
): string {
  const { drops, shears, curls } = steps(index);
  const shapes: { ink: number; points: Point[] }[] = [];
  for (const drop of drops) {
    for (const shape of shapes) {
      for (const p of shape.points) {
        const x = p[0] - drop.x;
        const y = p[1] - drop.y;
        const k = Math.sqrt(1 + drop.r ** 2 / Math.max(x * x + y * y, 1e-9));
        p[0] = drop.x + x * k;
        p[1] = drop.y + y * k;
      }
    }
    shapes.push({
      ink: drop.ink,
      points: Array.from({ length: POINTS }, (_, i) => {
        const angle = (i / POINTS) * Math.PI * 2;
        return [
          drop.x + drop.r * Math.cos(angle),
          drop.y + drop.r * Math.sin(angle),
        ];
      }),
    });
  }
  const paths = shapes.map(({ ink, points }) => {
    const warped = points.map(([startX, startY]): Point => {
      let x = startX;
      let y = startY;
      for (const [axis, amount, often, phase] of shears) {
        if (axis === 0) x += amount * Math.sin(y * often + phase);
        else y += amount * Math.sin(x * often + phase);
      }
      for (const curl of curls) {
        const vx = x - curl.x;
        const vy = y - curl.y;
        const t =
          curl.angle * Math.exp(-(vx * vx + vy * vy) / (curl.size * curl.size));
        x = curl.x + vx * Math.cos(t) - vy * Math.sin(t);
        y = curl.y + vx * Math.sin(t) + vy * Math.cos(t);
      }
      return [50 + (x / VIEW) * 50, 50 + (y / VIEW) * 50];
    });
    return `<path fill="${inks[ink]!}" d="${smooth(warped)}"/>`;
  });
  return `<rect x="-100" y="-100" width="300" height="300" fill="${inks[0]}"/>${paths.join("")}`;
}

/** The part of the bath within `view` of its centre, as a square SVG image. */
function drawingSvg(body: string, view = VIEW): string {
  const size = (view / VIEW) * 100;
  const from = ((100 - size) / 2).toFixed(1);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="${from} ${from} ${size.toFixed(1)} ${size.toFixed(1)}" preserveAspectRatio="xMidYMid slice">${body}</svg>`;
}

/** The wavy circle of a round drawing, as the points of a CSS polygon. */
export function outline(index: number): string {
  const rand = random(recipeAt(index).seed + 500);
  const a = rand() * 6.3;
  const b = rand() * 6.3;
  return Array.from({ length: POINTS }, (_, i) => {
    const t = (i / POINTS) * Math.PI * 2;
    const r = 47 + 1.9 * Math.sin(2 * t + a) + 1.1 * Math.sin(3 * t + b);
    return `${(50 + r * Math.cos(t)).toFixed(1)}% ${(50 + r * Math.sin(t)).toFixed(1)}%`;
  }).join(",");
}

export type Drawing = {
  /** The round drawing that stands for a cover. */
  url: string;
  clip: string;
};

const drawings = new Map<number, Drawing>();

const objectUrl = (svg: string) =>
  URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));

/** One per recipe, made when first needed and shared by all that show it. */
export function drawing(index: number): Drawing {
  let found = drawings.get(index);
  if (!found) {
    found = {
      url: objectUrl(drawingSvg(ink(index))),
      clip: `polygon(${outline(index)})`,
    };
    drawings.set(index, found);
  }
  return found;
}

let pool: { of: string; url: string } | null = null;

/**
 * The background: the ink of a recipe in these colours, seen from further away.
 * Only the last one is kept. It has the same address as long as it is the same:
 * `StrictMode` renders twice, and a second one would revoke the one in use.
 */
export function poolOf(index: number, inks = recipeAt(index).inks): string {
  const of = `${String(index)} ${inks.join()}`;
  if (pool?.of !== of) {
    if (pool) URL.revokeObjectURL(pool.url);
    pool = { of, url: objectUrl(drawingSvg(ink(index, inks), BATH)) };
  }
  return pool.url;
}
