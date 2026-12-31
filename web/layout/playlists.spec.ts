/** The playlists of every look, and saving the queue, in a real browser. */
import { expect, type Locator, type Page, test } from "@playwright/test";

import type { TemplateId } from "../src/core/template.ts";
import { entry, snapshot, state } from "../src/test/messages.ts";
import { oddTracks } from "../src/test/odd-music.ts";
import {
  album,
  answered,
  complete,
  start,
  track,
} from "../src/test/search-lines.ts";
import {
  boxes,
  contrastProblems,
  layoutProblems,
  moved,
  tapProblems,
} from "./checks.ts";
import { push } from "./player.ts";
import {
  answer,
  drawn,
  field,
  list,
  openPage,
  openPopup,
  popup,
  scrollTop,
  submit,
} from "./search.ts";

const looks: TemplateId[] = ["pour", "line"];

/** The behaviour does not depend on the size: one screen is enough. */
function onlyOn(name: string): void {
  test.skip(test.info().project.name !== name, `runs on the ${name} screen`);
}

function playing(queue = [entry(1), entry(2)]) {
  return snapshot({
    state: state({
      playback: {
        state: "paused",
        current: queue[0] ?? null,
        positionMs: 0,
        streamTitle: null,
      },
      queue,
    }),
  });
}

/** The page, and the commands that it sends from now on. */
async function open(
  page: Page,
  look: TemplateId,
  hash = "",
): Promise<string[]> {
  await openPage(page, look, hash);
  await page.route("**/api/playback/*", (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.route("**/api/playlists/save", (route) =>
    route.fulfill({ status: 204 }),
  );
  const sent: string[] = [];
  page.on("request", (request) => {
    const command = /\/api\/((?:playback|playlists|queue)\/\w+)$/.exec(
      request.url(),
    );
    if (command) sent.push(command[1]!);
  });
  await push(page, playing());
  await drawn(page);
  return sent;
}

const playlist = (name: string) =>
  album(name, { uri: `m3u:${name}`, artists: [], trackCount: null });

const numbered = (count: number) =>
  Array.from({ length: count }, (_, i) => `Playlist ${String(i + 1)}`);

/** The playlists with these names, all of one source. */
const listLines = (names: string[]) => [
  start(["m3u"]),
  answered("m3u", { albums: names.map(playlist) }),
  complete,
];

const songs = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    track(`local:${String(i + 1)}`, { title: `Song ${String(i + 1)}` }),
  );

const songLines = (count: number, more = false) => [
  start(["m3u"]),
  answered("m3u", { tracks: songs(count), more }),
  complete,
];

const asked = (page: Page) => page.evaluate(() => window.searches!.length);

/** Do what asks the server, and answer it. */
async function answering(
  page: Page,
  press: () => Promise<void>,
  ...lines: unknown[]
): Promise<void> {
  const before = await asked(page);
  await press();
  await page.waitForFunction((n) => window.searches!.length > n, before);
  await answer(page, ...lines);
  await drawn(page);
}

const row = (page: Page, name: string | RegExp) =>
  popup(page).locator(".search-item").getByRole("button", { name }).first();

const nameField = (page: Page) =>
  popup(page).getByRole("textbox", { name: "Name of the new playlist" });
const save = (page: Page) =>
  popup(page).getByRole("button", { name: "Save", exact: true });
/** The line above that field. */
const line = (page: Page) => popup(page).locator(".search-save [role=status]");
/** The head of what is opened. */
const title = (page: Page) => popup(page).locator(".search-name");
const facts = (page: Page) => popup(page).locator(".search-kind");
const close = (page: Page) =>
  popup(page).getByRole("button", { name: "Close search" });
const back = (page: Page) =>
  popup(page).getByRole("button", { name: "Back", exact: true });

/** From the start page to the list of playlists. */
async function openPlaylists(
  page: Page,
  names = ["Friday", "Saturday"],
): Promise<void> {
  await openPopup(page);
  await answering(
    page,
    () => row(page, "Playlists").click(),
    ...listLines(names),
  );
}

const openPlaylist = (page: Page, name: RegExp, ...lines: unknown[]) =>
  answering(page, () => row(page, name).click(), ...lines);

/** The next save finds the name taken. */
async function saveTaken(page: Page, name: string): Promise<void> {
  await page.route(
    "**/api/playlists/save",
    (route) => route.fulfill({ status: 409, json: {} }),
    { times: 1 },
  );
  await nameField(page).fill(name);
  await save(page).click();
  await expect(line(page)).toHaveText("This name is taken. Choose another.");
}

const emptyQueue = async (page: Page) => {
  await push(page, playing([]));
  await expect(line(page)).toHaveText("The queue is empty: nothing to save.");
};

/** Rows that are scrolled away are not laid out, so lay out all of them. */
const layOutAll = (page: Page) =>
  page.addStyleTag({
    content:
      ".search-song, .search-item { content-visibility: visible !important }",
  });

/** Until nothing moves any more. */
const still = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().length === 0);

const box = async (locator: Locator) => (await locator.boundingBox())!;

for (const look of looks) {
  test.describe(look, () => {
    test("Saving by touch and going on with keys", async ({ page }) => {
      onlyOn("phone");
      const sent = await open(page, look, "#/queue");
      await page.keyboard.press("/");
      await expect(field(page)).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await answering(
        page,
        () => page.keyboard.press("Enter"),
        ...listLines(["Monday"]),
      );
      await expect(title(page)).toHaveText("Playlists");

      await nameField(page).tap();
      await page.keyboard.type("Friday night");
      const before = await asked(page);
      await save(page).tap();
      // The list is asked again, and the focus leaves the field.
      await page.waitForFunction((n) => window.searches!.length > n, before);
      await answer(page, ...listLines(["Friday night", "Monday"]));
      await expect(list(page)).toBeFocused();
      expect(await scrollTop(page)).toBe(0);
      await expect(nameField(page)).toHaveValue("");
      await page.keyboard.press("Space");

      await expect.poll(() => sent).toContain("playback/play");
      expect(sent).toEqual(["playlists/save", "playback/play"]);
    });

    test("Adding by mouse and going on with keys", async ({ page }) => {
      onlyOn("desktop");
      const sent = await open(page, look);
      await openPlaylists(page, numbered(200));
      const at = row(page, /^Playlist 150\b/);
      await at.scrollIntoViewIfNeeded();
      await drawn(page);
      const read = await scrollTop(page);
      expect(read).toBeGreaterThan(1000);

      await openPlaylist(page, /^Playlist 150\b/, ...songLines(12));
      await popup(page)
        .getByRole("button", {
          name: "Add all to queue: Playlist 150, 12 songs",
          exact: true,
        })
        .click();
      await expect.poll(() => sent).toEqual(["queue/add"]);
      await page.keyboard.press("Escape");
      // Not `expect`: on a long page each look in vain holds the page up.
      await at.waitFor();
      await drawn(page);
      expect(await scrollTop(page)).toBe(read);
      await page.keyboard.press("ArrowDown");
      await answering(
        page,
        () => page.keyboard.press("Enter"),
        ...songLines(3),
      );

      await title(page).filter({ hasText: "Playlist 151" }).waitFor();
      expect(sent).toEqual(["queue/add"]);
    });

    test("Leaving from deep inside returns to the page", async ({ page }) => {
      onlyOn("phone");
      const sent = await open(page, look, "#/queue");
      await push(
        page,
        playing(Array.from({ length: 30 }, (_, i) => entry(i + 1))),
      );
      await drawn(page);
      await still(page);
      const first = await boxes(page);
      // In Line the queue is the page, which `#/queue` scrolls down to.
      const scrolled = await page.evaluate(() => window.scrollY);
      await page.keyboard.press("/");
      await submit(page, "mua");
      await answer(
        page,
        start(["local"]),
        answered("local", { tracks: songs(3) }),
        complete,
      );
      await answering(
        page,
        () => row(page, "Playlists").click(),
        ...listLines(["Friday"]),
      );
      await openPlaylist(page, /^Friday/, ...songLines(40));
      await list(page).evaluate((element) => {
        element.scrollTo({ top: element.scrollHeight, behavior: "instant" });
      });

      await close(page).tap();
      await expect(popup(page)).toHaveCount(0);
      expect(new URL(page.url()).hash).toBe("#/queue");
      expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
      await still(page);
      expect(moved(first, await boxes(page))).toEqual([]);
      await page.keyboard.press("Space");
      await expect.poll(() => sent).toEqual(["playback/play"]);

      const before = await asked(page);
      await page.keyboard.press("/");
      await expect(popup(page).getByText("Song 3")).toBeVisible();
      expect(await asked(page)).toBe(before);
    });

    test("The form does not move", async ({ page }) => {
      await open(page, look);
      await openPopup(page);
      const before = await asked(page);
      await row(page, "Playlists").click();
      await page.waitForFunction((n) => window.searches!.length > n, before);
      await still(page);
      const places = async () => ({
        field: await box(nameField(page)),
        save: await box(save(page)),
        line: (await box(line(page))).height,
      });
      await expect(line(page)).toHaveText("Save the queue as a playlist");
      const first = await places();
      // The sizes of design.md: one row of 52 px, "Save" 72 px wide or more.
      expect(first.field.height).toBeLessThanOrEqual(52);
      expect(first.save.height).toBe(52);
      expect(first.save.width).toBeGreaterThanOrEqual(72);
      // One line of 15 px text: longer words would push the field down.
      expect(first.line).toBeLessThan(30);

      await answer(page, ...listLines(numbered(20)));
      await drawn(page);
      expect(await places(), "with the playlists").toEqual(first);
      await saveTaken(page, "Friday");
      expect(await places(), "taken").toEqual(first);
      await emptyQueue(page);
      expect(await places(), "empty").toEqual(first);
    });

    test("Save has an edge or a face of its own", async ({ page }) => {
      await open(page, look);
      await openPlaylists(page);
      const seen = await save(page).evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          border: parseFloat(style.borderTopWidth),
          fill: style.backgroundColor,
        };
      });
      expect(seen.border > 0 || seen.fill !== "rgba(0, 0, 0, 0)").toBe(true);
    });

    test("the form is narrow where the screen is wide", async ({ page }) => {
      onlyOn("desktop");
      await open(page, look);
      await openPlaylists(page);
      expect(
        (await box(popup(page).locator(".search-save"))).width,
      ).toBeLessThanOrEqual(560);
      expect(
        (await box(popup(page).locator(".search-item").first())).width,
      ).toBeGreaterThan((await box(list(page))).width * 0.9);
    });

    test(
      "No odd name breaks a playlist page",
      { tag: "@edge" },
      async ({ page }) => {
        test.slow();
        test.setTimeout(180_000);
        await open(page, look);
        const names = Object.values(oddTracks).map(({ title }) => title);
        const check = async (where: string) => {
          expect.soft(await layoutProblems(page), where).toEqual([]);
        };
        await layOutAll(page);
        await openPopup(page);
        // Every name as a playlist, and as the source of one.
        const message = start(names.map((_, i) => `s${String(i)}`));
        message.sources.forEach((source, i) => {
          source.name = names[i]!;
        });
        await answering(
          page,
          () => row(page, "Playlists").click(),
          message,
          ...names.map((name, i) =>
            answered(`s${String(i)}`, {
              albums: [{ ...playlist(name), uri: `s${String(i)}:list` }],
            }),
          ),
          complete,
        );
        await check("list");
        const longest = "W".repeat(60);
        await saveTaken(page, longest);
        await check("taken");
        await nameField(page).fill("Wide Wide ".repeat(6));
        await emptyQueue(page);
        await check("empty queue");

        const onlyTitles = names.map((title, i) =>
          track(`s:${String(i)}`, {
            title,
            artists: [],
            album: null,
            lengthMs: null,
          }),
        );
        for (const [i, name] of names.entries()) {
          await answering(
            page,
            () => popup(page).locator(".search-item button").nth(i).click(),
            start(["s0"]),
            answered("s0", { tracks: onlyTitles, more: i % 2 === 1 }),
            complete,
          );
          await expect(title(page), name).toBeVisible();
          await check(`playlist ${String(i)}`);
          if (i === 0) {
            await popup(page)
              .locator("button[aria-expanded]")
              .evaluateAll((buttons) => {
                for (const button of buttons) (button as HTMLElement).click();
              });
            await drawn(page);
            await check("unfolded");
          }
          await back(page).click();
          await popup(page)
            .locator(".search-item")
            .nth(names.length - 1)
            .waitFor();
        }
      },
    );

    test(
      "Every control of a playlist page can be tapped",
      { tag: "@edge" },
      async ({ page, hasTouch }) => {
        test.skip(!hasTouch, "only where the screen is touched");
        test.slow();
        await open(page, look);
        await openPopup(page);
        expect(await tapProblems(page), "start page").toEqual([]);
        await answering(
          page,
          () => row(page, "Playlists").click(),
          ...listLines(["Friday", "Saturday"]),
        );
        expect(await tapProblems(page), "list").toEqual([]);
        await saveTaken(page, "Friday");
        expect(await tapProblems(page), "taken").toEqual([]);
        await openPlaylist(page, /^Friday/, ...songLines(12));
        await popup(page)
          .getByRole("button", { name: /^Song 1/ })
          .first()
          .click();
        expect(await tapProblems(page), "opened").toEqual([]);
      },
    );

    test("Every playlist page is readable and accessible", async ({ page }) => {
      await open(page, look);
      const check = async (where: string) => {
        await still(page);
        expect.soft(await contrastProblems(page), where).toEqual([]);
      };
      // It is in the top layer, but the contrast check does not know that.
      await page.addStyleTag({ content: "dialog:modal { z-index: 1000 }" });
      await openPlaylists(page);
      await check("list");
      await saveTaken(page, "Friday");
      await check("taken");
      await emptyQueue(page);
      await check("empty queue");
      await push(page, playing());
      await openPlaylist(page, /^Friday/, ...songLines(2));
      await check("opened");
    });

    test("Screens of the playlists", async ({ page }, { project }) => {
      test.slow();
      await open(page, look);
      const shot = async (where: string) => {
        await still(page);
        await page.screenshot({
          path: `layout-screenshots/playlists-${look}-${project.name}-${where}.png`,
        });
      };
      await openPopup(page);
      await shot("start");
      await answering(
        page,
        () => row(page, "Playlists").click(),
        ...listLines(["Friday night", "Saturday", ...numbered(10)]),
      );
      await shot("list");
      await saveTaken(page, "Friday night");
      await shot("taken");
      await emptyQueue(page);
      await shot("empty");
      await push(page, playing());
      await openPlaylist(page, /^Friday/, ...songLines(12));
      await shot("opened-12");
      await back(page).click();
      await openPlaylist(
        page,
        /^Saturday/,
        start(["m3u"]),
        answered("m3u", {
          tracks: songs(4).map((song) => ({
            ...song,
            artists: [],
            album: null,
            lengthMs: null,
          })),
        }),
        complete,
      );
      await expect(facts(page)).toHaveText("Playlist · 4 songs");
      await shot("titles-only");
      await back(page).click();
      await openPlaylist(page, /^Playlist 1\b/, ...songLines(500, true));
      await expect(facts(page)).toHaveText(
        "Playlist · adds its first 500 songs",
      );
      await shot("opened-500");
    });
  });
}
