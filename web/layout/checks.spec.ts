/**
 * The layout checks, checked: each has a small page that passes and one with
 * the fault it is there to catch.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { snapshot } from "../src/test/messages.ts";
import {
  boxes,
  contrastProblems,
  cutPixels,
  darkRowsBelowH,
  focusProblems,
  laidOutEntries,
  layoutProblems,
  longAnimations,
  missingLetters,
  moved,
  queueRoomProblems,
  shortenedTexts,
  tapProblems,
} from "./checks.ts";
import { installPlayer, push } from "./player.ts";

// Their pages choose their own sizes, so one screen is enough.
test.skip(({ hasTouch }) => hasTouch, "once is enough");

const BASE = `<!doctype html><html lang="en"><meta charset="utf-8">
<style>
  /* In a layer, so that the app's classes win, as they do in the app. */
  @layer base {
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font: 16px/1.4 system-ui, sans-serif; color: #000; background: #fff; }
    button { font: inherit; min-width: 44px; min-height: 44px; }
  }
</style>`;

const open = (page: Page, html: string) => page.setContent(BASE + html);

const has = (part: string) =>
  expect.arrayContaining([expect.stringContaining(part)]) as string[];

const unbroken = "MaximumArtistNameWithoutAnySpaces".repeat(3);

test("an artist name without spaces that overflows", async ({ page }) => {
  const song = (style: string) =>
    `<div data-slot="song" style="width: 200px"><p style="${style}">${unbroken}</p></div>`;

  await open(page, song("overflow-wrap: anywhere"));
  expect(await layoutProblems(page)).toEqual([]);

  await open(page, song(""));
  expect(await layoutProblems(page)).toEqual(has("outside div[song]"));

  await page.setViewportSize({ width: 320, height: 568 });
  const problems = await layoutProblems(page);
  expect(problems).toEqual(has("outside the page"));
  expect(problems).toContain("the page scrolls sideways");
});

test("a scrolling list that scrolls sideways", async ({ page }) => {
  const list = (style: string) =>
    `<ol style="width: 200px; overflow-y: auto"><li style="${style}">${unbroken}</li></ol>`;

  await open(page, list("overflow-wrap: anywhere"));
  expect(await layoutProblems(page)).toEqual([]);

  await open(page, list(""));
  expect(await layoutProblems(page)).toEqual(has("scrolls sideways"));
});

test("two buttons on top of each other", async ({ page }) => {
  const second = (left: number) =>
    `<button style="position: absolute; left: 0; top: 0; width: 100px">Play</button>
     <button style="position: absolute; left: ${String(left)}px; top: 0; width: 100px">Skip</button>`;

  await open(page, second(100));
  expect(await layoutProblems(page)).toEqual([]);

  await open(page, second(60));
  expect(await layoutProblems(page)).toContain(
    'button "Play" overlaps button "Skip"',
  );
});

test("two texts, or a text and a box, on top of each other", async ({
  page,
}) => {
  const texts = (top: number) =>
    `<p>Title</p><p style="margin-top: ${String(top)}px">Artist</p>`;
  await open(page, texts(0));
  expect(await layoutProblems(page)).toEqual([]);
  await open(page, texts(-16));
  expect(await layoutProblems(page)).toContain(
    'text of p "Title" overlaps text of p "Artist"',
  );

  await open(
    page,
    `<p>Title</p><div data-slot="progress" style="margin-top: -16px; height: 44px"></div>`,
  );
  expect(await layoutProblems(page)).toContain(
    'text of p "Title" overlaps div[progress] ""',
  );
});

test("boxes of different layers are compared only within one player", async ({
  page,
}) => {
  await open(
    page,
    `<div data-slot="name" style="position: fixed; top: 0; width: 100px; height: 50px"></div>
     <div data-slot="notice" style="position: fixed; top: 20px; width: 100px; height: 50px"></div>`,
  );

  expect(await layoutProblems(page)).toEqual([]);
  expect(await layoutProblems(page, { acrossLayers: "[data-slot]" })).toEqual(
    has("overlaps"),
  );
});

test("rows that are scrolled out of sight cover nothing", async ({ page }) => {
  await open(
    page,
    `<ol style="height: 100px; overflow-y: auto">
       ${"<li style='height: 60px'>Row</li>".repeat(5)}
     </ol>
     <button>Below the list</button>`,
  );

  expect(await layoutProblems(page)).toEqual([]);
});

test("a control covered by a fixed bar", async ({ page }) => {
  const bar = (top: number) =>
    `<button>Play</button>
     <div style="position: fixed; top: ${String(top)}px; left: 0; right: 0; height: 60px; background: #ccc"></div>`;

  await open(page, bar(100));
  expect(await tapProblems(page)).toEqual([]);
  expect(await layoutProblems(page)).toEqual([]);

  await open(page, bar(0));
  expect(await tapProblems(page)).toEqual([
    'button "Play" cannot be tapped: something covers it',
  ]);
});

test("text of a fixed layer under another one", async ({ page }) => {
  const layers = (top: number) =>
    `<div style="position: fixed; top: 0"><p>Status</p></div>
     <div style="position: fixed; top: ${String(top)}px; left: 0; right: 0; height: 60px; background: #ccc"></div>`;

  await open(page, layers(100));
  expect(await layoutProblems(page)).toEqual([]);

  await open(page, layers(0));
  expect(await layoutProblems(page)).toEqual(has("covers text of"));
});

// The browser hit-tests whole pixels: a point less than one above an edge can
// count as what lies below.
test("text that ends at the edge of a fixed bar", async ({ page }) => {
  await open(
    page,
    `<div id="list" style="position: fixed; top: 0; width: 200px; overflow: hidden auto"><p>Status</p><p>More</p></div>
     <div id="bar" style="position: fixed; left: 0; right: 0; height: 60px; background: #ccc"></div>`,
  );
  await page.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector("p")!);
    const { top, bottom } = range.getBoundingClientRect();
    // Three quarters of a pixel below the middle of the first line.
    const edge = `${String((top + bottom) / 2 + 0.75)}px`;
    document.querySelector<HTMLElement>("#list")!.style.height = edge;
    document.querySelector<HTMLElement>("#bar")!.style.top = edge;
  });

  expect(await layoutProblems(page)).toEqual([]);
});

test("a 40 px button", async ({ page }) => {
  const button = (size: number) =>
    `<button style="min-width: 0; min-height: 0; width: ${String(size)}px; height: ${String(size)}px">+</button>`;

  await open(page, button(44));
  expect(await tapProblems(page)).toEqual([]);

  await open(page, button(40));
  expect(await tapProblems(page)).toEqual(['button "+" is only 40 x 40 px']);
});

test("text cut off without an ellipsis", async ({ page }) => {
  const title = (style: string) =>
    `<p style="width: 100px; white-space: nowrap; overflow: hidden; ${style}">A title that is far too long</p>`;

  await open(page, title("text-overflow: ellipsis"));
  expect(await layoutProblems(page)).toEqual([]);
  expect(await shortenedTexts(page)).toEqual(["A title that is far too long"]);

  await open(page, title(""));
  expect(await layoutProblems(page)).toEqual(
    has("cut off without an ellipsis"),
  );
  expect(await shortenedTexts(page)).toEqual([]);
});

test("a line clamp shortens deliberately", async ({ page }) => {
  const title = (text: string) =>
    `<p style="width: 100px; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden">${text}</p>`;

  await open(page, title("Short"));
  expect(await shortenedTexts(page)).toEqual([]);

  const long = "A title that is far too long for two lines of it";
  await open(page, title(long));
  expect(await shortenedTexts(page)).toEqual([long]);
  expect(await layoutProblems(page)).toEqual([]);
});

test("a line clamp in a box too low for its lines", async ({ page }) => {
  const title = (height: string) =>
    `<div style="display: flex; flex-direction: column; height: ${height}"><p style="min-height: 0; width: 100px; line-height: 20px; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden">A title that is far too long for three lines of it, so it is shortened</p></div>`;

  await open(page, title("60px"));
  expect(await layoutProblems(page)).toEqual([]);

  await open(page, title("50px"));
  expect(await layoutProblems(page)).toEqual(has("cut through its lines"));
});

test("a text shortened to a sliver", async ({ page }) => {
  const line = (width: string) =>
    `<p style="width: ${width}; overflow: hidden; white-space: nowrap; text-overflow: ellipsis">Charity Album</p>`;

  await open(page, line("80px"));
  expect(await layoutProblems(page)).toEqual([]);

  await open(page, line("12px"));
  expect(await layoutProblems(page)).toEqual(has("shortened to a sliver"));
});

test("a box that moves", async ({ page }) => {
  await open(
    page,
    `<h2 data-slot="song" style="height: 60px"><button>Song</button></h2>
     <div data-slot="transport" style="height: 60px"><button>Play</button></div>
     <ol><li data-tlid="1" style="height: 60px">Entry</li></ol>`,
  );
  const first = await boxes(page);
  expect(moved(first, await boxes(page))).toEqual([]);

  // The music may change, and the title's button may be missing.
  await page.evaluate(() => {
    document.querySelector("li")!.style.height = "90px";
    document.querySelector("h2")!.innerHTML = "Nothing is playing";
  });
  expect(moved(first, await boxes(page))).toEqual([]);

  await page.evaluate(() => {
    document.querySelector("h2")!.style.height = "61px";
  });
  expect(moved(first, await boxes(page))).toEqual(
    has("slot:transport#1 moved"),
  );

  await page.evaluate(() => {
    document.querySelector("h2")!.style.height = "60px";
    document.querySelector("[data-slot=transport] button")!.remove();
  });
  expect(moved(first, await boxes(page))).toEqual([
    "control:transport:button#1 disappeared",
  ]);
});

test("a queue that is squeezed out", async ({ page }) => {
  const queue = (slab: number) =>
    `<h2 tabindex="-1">Queue</h2>
     <ol>${"<li data-tlid='1' style='height: 80px'>Entry</li>".repeat(20)}</ol>
     <div style="position: fixed; bottom: 0; left: 0; right: 0; height: ${String(slab)}px; background: #ccc"></div>
     <div style="position: fixed; inset: 30px 0 auto; height: 200px; pointer-events: none"></div>`;
  await page.setViewportSize({ width: 320, height: 360 });

  await open(page, queue(100));
  expect(await queueRoomProblems(page)).toEqual([]);

  await open(page, queue(200));
  expect(await queueRoomProblems(page)).toEqual([
    "only 1 whole queue entries can be seen",
  ]);
});

test("a queue that is laid out whole", async ({ page }) => {
  const queue = (style: string) =>
    `<ol>${`<li data-tlid="1" style="height: 68px; ${style}"><div>Entry</div></li>`.repeat(1000)}</ol>`;

  await open(
    page,
    queue("content-visibility: auto; contain-intrinsic-size: auto 68px"),
  );
  await expect.poll(() => laidOutEntries(page)).toBeLessThan(100);

  await open(page, queue(""));
  expect(await laidOutEntries(page)).toBe(1000);
});

test("a colour without enough contrast", async ({ page }) => {
  await open(page, `<p style="color: #555">Readable</p>`);
  expect(await contrastProblems(page)).toEqual([]);

  await open(page, `<p style="color: #aaa">Faint</p>`);
  expect(await contrastProblems(page)).toEqual(has("Faint"));

  // Over a picture axe cannot tell, which must not pass either.
  await open(
    page,
    `<p style="background-image: linear-gradient(#000, #fff)">Undecided</p>`,
  );
  expect(await contrastProblems(page)).toEqual(has("Undecided"));
});

/** The fonts of the concepts, whose files are those that will ship. */
function conceptFonts(concept: string): string {
  const folder = join("..", "design", "concepts", concept);
  const css = readFileSync(join(folder, "style.css"), "utf8");
  return (css.match(/@font-face\s*\{[^}]*\}/g) ?? [])
    .join("\n")
    .replace(/url\(([^)]+)\)/g, (_, file: string) => {
      const data = readFileSync(join(folder, file)).toString("base64");
      return `url(data:font/woff2;base64,${data})`;
    });
}

const fonts = {
  Commissioner: conceptFonts("1-pour"),
  Geologica: conceptFonts("2-line"),
};

test("a font that lacks Vietnamese letters", async ({ page }) => {
  const letters = "aỖỹ ₫";
  await open(page, `<style>${fonts.Commissioner}</style>`);
  expect(await missingLetters(page, "Commissioner", letters)).toEqual([]);

  const latin = fonts.Commissioner.split("\n@font-face")[0] ?? "";
  await open(page, `<style>${latin}</style>`);
  expect(await missingLetters(page, "Commissioner", letters)).toEqual([
    "Ỗ",
    "ỹ",
    "₫",
  ]);
});

test("an animation that reduced motion does not stop", async ({ page }) => {
  const fading = (duration: string) =>
    `<style>@keyframes fade { from { opacity: 0 } }</style>
     <p style="animation: fade ${duration} 1s backwards">Fading</p>`;

  await open(page, fading("0.01ms"));
  expect(await longAnimations(page)).toEqual([]);

  await open(page, fading("2s"));
  expect(await longAnimations(page)).toEqual(["P for 2000 ms"]);
});

const assets = join("..", "src", "mopidy_coffee", "static", "assets");

/** The app's own stylesheet, as built. */
const appCss = () =>
  readdirSync(assets)
    .filter((file) => file.endsWith(".css"))
    .map((file) => readFileSync(join(assets, file), "utf8"))
    .join("\n");

type Size = [
  fontSize: number,
  lineHeight: number,
  lines: 1 | 2 | 3,
  weight?: number,
];

/** Every text size of design.md, decision 9. */
const SIZES: Record<"music-fit" | "music-clamp" | "music-line", Size[]> = {
  // Titles of size xl, l and m.
  "music-fit": [
    [34, 41, 2],
    [23, 28, 2],
    [28, 34, 2],
    [22, 27, 2],
    [46, 55, 2],
    [28, 34, 3],
    [26, 31, 3],
    [42, 51, 2],
    [38, 46, 2],
    [27, 32, 3],
    [32, 38, 2],
    [30, 36, 2],
    [84, 101, 1],
    [56, 67, 2],
    [36, 43, 3],
    [34, 41, 2],
    [32, 38, 2],
    [24, 29, 3],
  ],
  // Titles of size s, and the titles of queue entries.
  "music-clamp": [
    [24, 35, 2],
    [22, 32, 2],
    [28, 41, 2],
    [24, 35, 3],
    [28, 41, 3],
    // Line's artists on a phone.
    [20, 29, 2],
    [16, 23, 2],
    // Queue titles are bold.
    [16, 23, 2, 700],
    [17, 25, 3],
  ],
  // By-lines and the second line of queue entries.
  "music-line": [
    [17, 23, 1],
    [19, 26, 1],
    [16, 23, 1],
    [14, 18, 1],
    [20, 27, 1],
    [15, 21, 1],
    [26, 36, 1],
    [18, 25, 1],
  ],
};

const SHORTENING = {
  1: "block truncate",
  2: "line-clamp-2",
  3: "line-clamp-3",
};

/** `#box`, black on white, with room around it for what it may cut. */
async function box(
  page: Page,
  css: string,
  { text, classes, style }: { text: string; classes: string; style: string },
) {
  await page.setContent(
    `${BASE}<style>${css}</style>
     <div id="frame" style="display: inline-block; padding: 1em; background: #fff; font-size: ${style.match(/font-size: (\d+px)/)?.[1] ?? "16px"}">
       <div id="box" class="${classes}" style="width: 12em; color: #000; white-space: ${classes.includes("truncate") ? "nowrap" : "pre-line"}; ${style}">${text}</div>
     </div>`,
  );
  await page.evaluate(() => document.fonts.ready);
}

const font = (
  family: string,
  size: number,
  lineHeight: number,
  weight = size > 20 ? 800 : 400,
) =>
  `font-family: ${family}; font-size: ${String(size)}px; line-height: ${String(lineHeight)}px; font-weight: ${String(weight)}`;

const TALL = "ỖẴỂỮ";
const DEEP = "ỤỰẠỢgyj";

test.describe("accents are neither cut nor left over", () => {
  for (const family of ["Commissioner", "Geologica"] as const) {
    for (const [name, sizes] of Object.entries(SIZES)) {
      test(`${family}, ${name}`, async ({ page }) => {
        const css = appCss() + fonts[family];
        const cut: string[] = [];
        for (const [size, lineHeight, lines, weight] of sizes) {
          const classes = `${SHORTENING[lines]} ${name}`;
          const style = font(family, size, lineHeight, weight);
          const texts = lines === 1 ? [TALL, DEEP] : [`${TALL}\n${DEEP}`];
          for (const text of texts) {
            await box(page, css, { text, classes, style });
            const pixels = await cutPixels(page);
            if (pixels > 3) {
              cut.push(
                `${String(size)}/${String(lineHeight)}: ${String(pixels)} pixels of ${text} are cut`,
              );
            }
          }
          if (name === "music-clamp") {
            const text = `${TALL}\nH\n${TALL}\n${TALL}`;
            await box(page, css, {
              text,
              classes: `line-clamp-2 ${name}`,
              style,
            });
            const rows = await darkRowsBelowH(page);
            if (rows > 1) {
              cut.push(
                `${String(size)}/${String(lineHeight)}: ${String(rows)} rows of the hidden line show`,
              );
            }
          }
        }
        expect(cut).toEqual([]);
      });
    }
  }

  test("a class without room for accents cuts them", async ({ page }) => {
    await box(page, appCss(), {
      text: TALL,
      classes: "block truncate",
      style: font("system-ui", 40, 40),
    });

    expect(await cutPixels(page)).toBeGreaterThan(3);
  });

  test("a clamp with room below shows the hidden line", async ({ page }) => {
    await box(page, appCss(), {
      text: `${TALL}\nH\n${TALL}\n${TALL}`,
      classes: "line-clamp-2",
      style: `${font("system-ui", 40, 48)}; padding-bottom: 0.3em`,
    });

    expect(await darkRowsBelowH(page)).toBeGreaterThan(1);
  });
});

test("the fake player reaches the app", async ({ page }) => {
  await installPlayer(page);
  await page.goto("./");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Mopidy Coffee",
  );
  await push(page, snapshot({ version: "1" }));

  // A message with another version reloads the page.
  const reloaded = page.waitForEvent("load");
  await push(page, snapshot({ version: "2" }));

  await reloaded;
});

test("a focused control under a fixed bar", async ({ page }) => {
  const bar = (top: number) =>
    `<button style="position: absolute; top: 100px">Song</button>
     <div style="position: fixed; top: ${String(top)}px; left: 0; width: 100%; height: 40px; background: #000"></div>`;

  await open(page, bar(200));
  await page.keyboard.press("Tab");
  expect(await focusProblems(page)).toEqual([]);

  await open(page, bar(120));
  await page.keyboard.press("Tab");
  expect(await focusProblems(page)).toEqual(has('"Song" is covered'));
});
