/**
 * The eight ink recipes of the concept and the plate colours of each: ink is
 * the calm dark plate, paper the calm light sheet, tint the quiet fills on it
 * and accent the controls on ink. Recipe 0 also stands for "nothing playing".
 */

/** What a recipe or a cover gives. */
export type Colours = {
  /** The bath and three inks dropped into it. */
  inks: [string, string, string, string];
  ink: string;
  paper: string;
  tint: string;
  accent: string;
};

type Recipe = Colours & {
  name: string;
  seed: number;
  style: "swirl" | "rings" | "waves" | "comb";
};

const table: Recipe[] = [
  {
    name: "Kitchen Radio",
    seed: 11,
    style: "swirl",
    inks: ["#e23d28", "#f9c63f", "#0f6a5b", "#f7b4c2"],
    ink: "#0a3a34",
    paper: "#fbe8ec",
    tint: "#f9cdd7",
    accent: "#f9c63f",
  },
  {
    name: "Low Season",
    seed: 23,
    style: "rings",
    inks: ["#1d5fa8", "#bfe4ea", "#e0592a", "#0e2c55"],
    ink: "#0e2c55",
    paper: "#e2f1f5",
    tint: "#bfe0e8",
    accent: "#ff9a6b",
  },
  {
    name: "Night Market",
    seed: 37,
    style: "comb",
    inks: ["#f28a17", "#0d3140", "#ee4f5f", "#fbdf8e"],
    ink: "#0d3140",
    paper: "#fdeccb",
    tint: "#fad896",
    accent: "#ffae4a",
  },
  {
    name: "Timetable",
    seed: 41,
    style: "waves",
    inks: ["#1f9a62", "#f3f0d2", "#f2552c", "#17306e"],
    ink: "#152a5e",
    paper: "#e4f3e6",
    tint: "#c0e4c9",
    accent: "#7fe0a4",
  },
  {
    name: "Ground Floor",
    seed: 58,
    style: "rings",
    inks: ["#12a5a2", "#f4e13a", "#22262a", "#d6f3e8"],
    ink: "#22262a",
    paper: "#dff4ec",
    tint: "#bde7d9",
    accent: "#f4e13a",
  },
  {
    name: "Long Titles",
    seed: 64,
    style: "comb",
    inks: ["#7cc5ee", "#4a2217", "#e2a21f", "#f5a89c"],
    ink: "#41190f",
    paper: "#e3f2fb",
    tint: "#bfe1f5",
    accent: "#9ad6f7",
  },
  {
    name: "Fruit Stand",
    seed: 72,
    style: "swirl",
    inks: ["#ff7d1c", "#d61f59", "#b9d636", "#17653a"],
    ink: "#5f0d33",
    paper: "#f3f6d3",
    tint: "#dfe9a0",
    accent: "#ff9d4f",
  },
  {
    name: "Small Hours",
    seed: 89,
    style: "waves",
    inks: ["#f58c79", "#3d0c20", "#a6d3e9", "#e5b338"],
    ink: "#3d0c20",
    paper: "#fbe4de",
    tint: "#f7c8bb",
    accent: "#a6d3e9",
  },
];

const DANGER = "#9c1020";

/** The colour variables that `pour.css` reads. */
export function variablesOf(
  colours: Omit<Colours, "inks">,
): Record<string, string> {
  const { ink, paper, tint, accent } = colours;
  return {
    "--pour-ink": ink,
    "--pour-paper": paper,
    "--pour-tint": tint,
    "--pour-accent": accent,
    "--pour-ink-soft": mix(ink, paper, 0.8),
    "--pour-ink-lift": mix(accent, ink, 0.24),
    // Marks the sliders' tracks, which the lift alone hardly shows.
    "--pour-rail": mix(tint, ink, 0.5),
    "--pour-danger": DANGER,
  };
}

/**
 * Every pair of colours that the style sheet or a component puts together:
 * foreground, background and the ratio it needs. The queue button's fill is not
 * listed against the slab, because its words name it.
 */
export function pairsOf(
  colours: Omit<Colours, "inks">,
): [string, string, number][] {
  const { ink, paper, tint, accent } = colours;
  const variables = variablesOf(colours);
  const soft = variables["--pour-ink-soft"]!;
  const lift = variables["--pour-ink-lift"]!;
  const rail = variables["--pour-rail"]!;
  return [
    // The slab, the name plate and messages.
    [paper, ink, 4.5],
    [tint, ink, 4.5],
    [paper, lift, 4.5],
    [accent, ink, 3],
    [rail, ink, 3],
    // The queue and the dialogs.
    [ink, paper, 4.5],
    [soft, paper, 4.5],
    [ink, tint, 4.5],
    [DANGER, paper, 4.5],
  ];
}

/** Every recipe with its colour variables. */
export const recipes = table.map((recipe) => ({
  ...recipe,
  variables: variablesOf(recipe),
}));

export const schemes = recipes.map((recipe) => ({
  name: recipe.name,
  pairs: pairsOf(recipe),
}));

/**
 * `color-mix(in oklab, a <part>, b)`, computed here so that the contrast test
 * sees the colour that is painted.
 */
export function mix(a: string, b: string, part: number): string {
  const [first, second] = [toOklab(a), toOklab(b)];
  const [l, m, n] = first.map((x, i) => x * part + second[i]! * (1 - part));
  return fromOklab(l!, m!, n!);
}

export function toOklab(colour: string): number[] {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = parseInt(colour.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function fromOklab(lightness: number, a: number, b: number): string {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return `#${[
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
    .map((linear) => {
      const value =
        linear <= 0.0031308
          ? 12.92 * linear
          : 1.055 * linear ** (1 / 2.4) - 0.055;
      return Math.round(Math.min(Math.max(value, 0), 1) * 255)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;
}
