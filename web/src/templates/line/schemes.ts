/** The colours of the lines, after the concept, and what stands on them. */

export const INK = "#12151d";
const MUTED = "#4a5160";
const GROUND = "#ffffff";
const WASH = "#eef1f6";
const DANGER = "#9c1020";

export type Line = {
  name: string;
  colour: string;
  /** Text and icons on the colour. */
  on: string;
  /** Track that the train has passed. */
  pale: string;
};

const line = (
  name: string,
  colour: string,
  pale: string,
  on = GROUND,
): Line => ({ name, colour, on, pale });

/** In the order that `sources.ts` numbers them. */
export const lines: Line[] = [
  line("blue", "#0b50d0", "#bccff3"),
  line("green", "#007a4b", "#b5daca"),
  line("red", "#d3123f", "#f5becb"),
  line("orange", "#ff9a00", "#ffdfae", INK),
  line("violet", "#5b32b8", "#d3c7ee"),
  line("teal", "#00707f", "#b3d9de"),
  line("magenta", "#b0189b", "#efc2ea"),
  line("brown", "#80461b", "#e0cdbd"),
];

const variables = ({ colour, on }: { colour: string; on: string }) => ({
  "--line-colour": colour,
  "--line-on": on,
  "--line-danger": DANGER,
});

/** The variables of the sign, for each line, and black without a track. */
export const signs = lines.map(variables);
export const noSign = variables({ colour: INK, on: GROUND });

/**
 * Every pair of colours that the style sheet or a component puts together:
 * foreground, background and the ratio it needs. The route, the passed track
 * and the train are drawings that the text beside them says again.
 */
export const schemes: {
  name: string;
  pairs: [string, string, number][];
}[] = lines.map(({ name, colour, on }) => ({
  name,
  pairs: [
    // The sign, the current entry and the badges.
    [on, colour, 4.5],
    [colour, on, 4.5],
    // The queue and the dialogs.
    [INK, GROUND, 4.5],
    [MUTED, GROUND, 4.5],
    [INK, WASH, 4.5],
    [DANGER, GROUND, 4.5],
    // The message, and the rings of the stations.
    [GROUND, INK, 4.5],
    [INK, GROUND, 3],
  ],
}));
