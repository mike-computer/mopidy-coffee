/** Covers in every look, in a real browser. */
import { expect, type Page, test } from "@playwright/test";

import type { TemplateId } from "../src/core/template.ts";
import { entry, snapshot, state } from "../src/test/messages.ts";
import {
  album,
  answered,
  artist,
  complete,
  start,
  track,
} from "../src/test/search-lines.ts";
import { contrastProblems, layoutProblems, moved } from "./checks.ts";
import { installCovers, type Picture, type Rgb } from "./covers.ts";
import { push } from "./player.ts";
import { answer, drawn, openPage, openPopup, popup, submit } from "./search.ts";

const looks: TemplateId[] = ["pour", "line"];

const RED: Rgb = [210, 40, 30];
const BLUE: Rgb = [20, 60, 200];
const square = (colour: Rgb, size = 600): Picture => ({
  width: size,
  height: size,
  colour,
});

/** Wide, tall, tiny, white and black. */
const ODD: Picture[] = [
  { width: 1280, height: 720, colour: RED },
  { width: 300, height: 900, colour: BLUE },
  square(RED, 3),
  square([255, 255, 255]),
  square([0, 0, 0]),
];
/** A number at the end of an address says which of them it gets. */
const oddCover = (uri: string) =>
  ODD[Number(/\d+$/.exec(uri)?.[0] ?? 0) % ODD.length]!;

const queueOf = (count: number) =>
  Array.from({ length: count }, (_, i) => entry(i + 1));

function playing(queue = queueOf(12)) {
  return snapshot({
    state: state({
      playback: {
        state: "paused",
        current: queue[0]!,
        positionMs: 61_000,
        streamTitle: null,
      },
      queue,
    }),
  });
}

/**
 * Covers load one at a time, and on a busy machine a row of them takes longer
 * than a check waits by itself. What counts is that they arrive.
 */
const LOADED = { timeout: 15_000 };

type Rect = { x: number; y: number; width: number; height: number };
type Place = { place: Rect; picture: Rect | null; natural: number };

/** Every cover's place that is in sight, and the picture in it. */
function inSight(page: Page, root = "body"): Promise<Place[]> {
  return page.evaluate((root) => {
    const places = [
      ...document.querySelector(root)!.querySelectorAll(".cover"),
    ];
    if (places.length === 0) return [];
    const rect = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    return new Promise<Place[]>((resolve) => {
      const observer = new IntersectionObserver((entries) => {
        observer.disconnect();
        resolve(
          entries
            .filter((entry) => entry.isIntersecting)
            .map(({ target }) => {
              const picture = target.querySelector<HTMLImageElement>(
                ":scope > :nth-child(2)",
              );
              return {
                place: rect(target),
                picture: picture && rect(picture),
                natural: picture?.naturalWidth ?? 0,
              };
            }),
        );
      });
      for (const place of places) observer.observe(place);
    });
  }, root);
}

/** Wait until every cover in sight has its picture. */
async function allShown(page: Page, root?: string): Promise<Place[]> {
  await expect
    .poll(async () => {
      const places = await inSight(page, root);
      return places.length > 0 && places.every(({ natural }) => natural > 0);
    }, LOADED)
    .toBe(true);
  return inSight(page, root);
}

/** What does not fill its place, which is also the drawing's. */
const misfits = (places: Place[]) =>
  places.filter(({ place, picture }) =>
    (["x", "y", "width", "height"] as const).some(
      (side) => Math.abs(place[side] - picture![side]) > 0.5,
    ),
  );

const visit = (page: Page, hash: string) =>
  page.evaluate((to) => {
    window.location.hash = to;
  }, hash);

/** The pixels of a picture as it is shown: those at the top and in the middle. */
function colours(page: Page, selector: string) {
  return page.locator(selector).evaluate((image: HTMLImageElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const at = (y: number) => [
      ...context.getImageData(canvas.width / 2, y, 1, 1).data.slice(0, 3),
    ];
    return { top: at(2), middle: at(canvas.height / 2) };
  });
}

const near = (colour: number[], wanted: Rgb) =>
  colour.every((value, index) => Math.abs(value - wanted[index]!) < 12);

/** The box of everything but the pictures. */
const everything = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll("body *:not(.cover > :nth-child(2))")].map(
        (element, index) => {
          const { left, top, width, height } = element.getBoundingClientRect();
          return [String(index), { left, top, width, height }];
        },
      ),
    ),
  );

const player = ".pour-cover, .line-cover";
const pictureIn = (place: string) =>
  place
    .split(", ")
    .map((selector) => `${selector} > :nth-child(2)`)
    .join(", ");

for (const look of looks) {
  test(
    `${look}: odd covers fill their place`,
    { tag: "@edge" },
    async ({ page }) => {
      await openPage(page, look);
      await installCovers(page, oddCover);
      for (const [index, picture] of ODD.entries()) {
        // Each of them in the player, one after the other.
        const queue = queueOf(12).map((song) => ({
          ...song,
          uri: `fake:${String(index)}:${String(song.tlid - 1 + index)}`,
        }));
        await push(page, playing(queue));
        const where = `${String(picture.width)} x ${String(picture.height)}`;
        for (const view of ["#/", "#/queue"]) {
          await visit(page, view);
          await drawn(page);
          const places = await allShown(page);
          expect(misfits(places), `${where} ${view}`).toEqual([]);
          expect(
            Math.max(...places.map(({ natural }) => natural)),
          ).toBeLessThan(361);
          expect(
            await layoutProblems(page, { acrossLayers: "[data-player]" }),
            `${where} ${view}`,
          ).toEqual([]);
        }
      }
    },
  );

  test(`${look}: odd covers fill their place in the search results`, async ({
    page,
  }) => {
    await openPage(page, look);
    await installCovers(page, oddCover);
    await push(page, playing());
    await openPopup(page);
    await submit(page, "mua");
    await answer(
      page,
      start(["local"]),
      answered("local", {
        tracks: [1, 2].map((n) => track(`local:${String(n)}`)),
        artists: [3, 4].map((n) =>
          artist(`Artist ${String(n)}`, { uri: `local:artist:${String(n)}` }),
        ),
        albums: [5, 6].map((n) =>
          album(`Album ${String(n)}`, { uri: `local:album:${String(n)}` }),
        ),
      }),
      complete,
    );
    await expect(popup(page).getByText("Album 6")).toBeAttached();
    await drawn(page);

    const places = await allShown(page, "dialog");

    expect(misfits(places)).toEqual([]);
    expect(await layoutProblems(page)).toEqual([]);
    // A look may leave a song without a cover where there is no room.
    const songs = popup(page).locator(".search-song .cover");
    const none = look === "line" && page.viewportSize()!.width < 560;
    await expect(songs.first()).toBeVisible({ visible: !none });
    if (!none)
      await expect(songs.first().locator("> :nth-child(2)")).toBeVisible();
  });

  test(`${look}: black bars are cut off`, async ({ page }) => {
    await openPage(page, look);
    const bars: Record<string, Rgb> = {
      "fake:1": [0, 0, 0],
      "fake:2": BLUE,
    };
    await installCovers(page, (uri) => ({
      width: 640,
      height: 480,
      colour: RED,
      bars: bars[uri]!,
    }));
    await push(page, playing(queueOf(2)));
    await allShown(page);

    const cut = await colours(page, pictureIn(player));

    expect(near(cut.middle, RED) && near(cut.top, RED), String(cut.top)).toBe(
      true,
    );
    // Bars of another colour belong to the picture.
    await push(page, playing(queueOf(2).reverse()));
    await expect
      .poll(async () =>
        near((await colours(page, pictureIn(player))).top, BLUE),
      )
      .toBe(true);
  });

  test(`${look}: a late cover moves nothing`, async ({ page }) => {
    for (const view of ["", "#/queue"]) {
      let release = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await openPage(page, look, view);
      await installCovers(page, () => square(RED), gate);
      await push(page, playing());
      await drawn(page);
      // Line wipes the colour of the source before off its sign.
      await expect(page.locator(".line-wipe")).toHaveCount(0);
      const drawings = await everything(page);
      expect(await page.locator(".cover > :nth-child(2)").count()).toBe(0);

      release();
      await allShown(page);
      await drawn(page);

      expect(moved(drawings, await everything(page)), view).toEqual([]);
      await page.goto("about:blank");
      await page.unrouteAll({ behavior: "wait" });
    }
  });

  test(`${look}: only covers on the screen are loaded`, async ({ page }) => {
    await openPage(page, look, "#/queue");
    const { asked } = await installCovers(page, () => square(RED));
    await push(page, playing(queueOf(1000)));
    await allShown(page);

    expect(asked.length).toBeGreaterThan(1);
    expect(asked.length).toBeLessThan(100);
    expect(asked).not.toContain("fake:1000");

    const last = page.locator('[data-tlid="1000"]');
    await last.scrollIntoViewIfNeeded();
    const picture = last.locator(".cover > :nth-child(2)").first();
    // Not `expect`: each time it looks in vain, Playwright describes all 1,000
    // rows for its report. That held the page up for seconds, on CI for 15.
    await picture.waitFor({ state: "attached" });
  });

  test(`${look}: the drawing stays without a cover`, async ({ page }) => {
    await openPage(page, look);
    await installCovers(page, (uri) =>
      uri === "fake:1" ? "broken" : square(RED),
    );
    await push(page, playing(queueOf(2)));
    // The next song is loaded after the current one.
    await visit(page, "#/queue");
    const next = page.locator('[data-tlid="2"] .cover > :nth-child(2)');
    await expect(next.first()).toBeAttached();
    await visit(page, "#/");

    const place = page.locator(player);
    await expect(place.locator(":scope > *")).toHaveCount(1);
    await expect(place.locator(":scope > *")).toBeVisible();
  });

  test(`${look}: every cover leaves the text readable`, async ({ page }) => {
    const covers: Record<string, Rgb> = {
      white: [255, 255, 255],
      black: [0, 0, 0],
      grey: [128, 128, 128],
      yellow: [255, 230, 0],
      red: RED,
    };
    await openPage(page, look);
    await installCovers(page, (uri) => square(covers[uri.split(":")[1]!]!));
    for (const name of Object.keys(covers)) {
      const queue = queueOf(8).map((song) => ({
        ...song,
        uri: `fake:${name}:${String(song.tlid)}`,
      }));
      await push(page, playing(queue));
      for (const view of ["#/", "#/queue"]) {
        await visit(page, view);
        await drawn(page);
        await allShown(page);
        expect(await contrastProblems(page), `${name} ${view}`).toEqual([]);
      }
    }
  });
}
