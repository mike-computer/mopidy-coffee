/**
 * The folders, and the ways from a song to its artists and album, of every look
 * in a real browser.
 */
import { expect, type Page, test } from "@playwright/test";

import type { Entry } from "../src/api/messages";
import type { TemplateId } from "../src/core/template.ts";
import { entry, snapshot, state } from "../src/test/messages.ts";
import { oddTracks } from "../src/test/odd-music.ts";
import {
  album,
  answered,
  artist,
  complete,
  folder,
  start,
  track,
} from "../src/test/search-lines.ts";
import { contrastProblems, layoutProblems, tapProblems } from "./checks.ts";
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
  test.skip(
    () => test.info().project.name !== name,
    `runs on the ${name} screen`,
  );
}

const linked = entry(2, {
  title: "Linked",
  artists: ["Ann", "Bob"],
  album: "Blue",
  albumUri: "local:album:blue",
  artistUris: [null, "local:artist:bob"],
});

function playing(current: Entry = entry(1), queue = [current, linked]) {
  return snapshot({
    state: state({
      playback: {
        state: "paused",
        current,
        positionMs: 0,
        streamTitle: null,
      },
      queue,
    }),
  });
}

async function open(page: Page, look: TemplateId, hash = ""): Promise<void> {
  await openPage(page, look, hash);
  await push(page, playing());
  await drawn(page);
}

const songs = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    track(`local:${String(i + 1)}`, {
      title: `Song ${String(i + 1)}`,
      album: "W",
      albumUri: "local:album:w",
      artistUris: ["local:artist:i"],
    }),
  );

const asked = (page: Page) => page.evaluate(() => window.searches!.length);

const row = (page: Page, name: string | RegExp) =>
  popup(page).locator(".search-item").getByRole("button", { name }).first();

/** Do what asks the server, and answer it. */
async function answering(
  page: Page,
  press: () => Promise<void>,
  ...lines: unknown[]
): Promise<void> {
  const before = await asked(page);
  await press();
  await page.waitForFunction((n) => window.searches!.length > n, before);
  await answer(page, ...lines, complete);
  await drawn(page);
}

/** The lines of a list of sources with these names. */
const sourceLines = (names: string[]) => {
  const message = start(names.map((_, i) => `s${String(i)}`));
  message.sources.forEach((source, i) => {
    source.name = names[i]!;
  });
  return [
    message,
    ...names.map((name, i) =>
      answered(`s${String(i)}`, {
        folders: [folder(name, { uri: `s${String(i)}:root` })],
      }),
    ),
  ];
};

const listSources = (page: Page, names = ["Files", "Local media"]) =>
  answering(
    page,
    () => row(page, "Browse folders").click(),
    ...sourceLines(names),
  );

const folderLines = (rows: Parameters<typeof answered>[1]) => [
  start(["s0"]),
  answered("s0", rows),
];

const mixed = () => ({
  folders: [folder("Jazz"), folder("Rock")],
  tracks: songs(3),
  artists: [artist("Muse")],
  albums: [album("Absolution")],
});

/** The head of what is opened, or nothing on the start page. */
const name = (page: Page) => popup(page).locator(".search-name");

/** The details of the queued song, opened by its row in the queue. */
async function openDetails(page: Page, tlid = 2): Promise<void> {
  await page.locator(`[data-tlid="${String(tlid)}"] [data-details]`).click();
  await expect(
    page.getByRole("dialog", { name: "Song details" }),
  ).toBeVisible();
}

const inDetails = (page: Page, text: string) =>
  page
    .getByRole("dialog", { name: "Song details" })
    .getByRole("button", { name: text, exact: true });

/** Its album, pressed in the details. */
const openAlbum = (page: Page, text = "Blue") =>
  answering(
    page,
    () => inDetails(page, text).click(),
    start(["local"]),
    answered("local", { tracks: songs(3) }),
  );

/** Pour has its queue in a sheet on a small screen. */
const queueHash = (look: TemplateId) => (look === "pour" ? "#/queue" : "");

const focused = (page: Page) => page.locator(":focus");

for (const look of looks) {
  test.describe(look, () => {
    test.describe("on a phone", () => {
      onlyOn("phone");

      test("Going back returns to the queue", async ({ page }) => {
        const hash = queueHash(look);
        await open(page, look, hash);
        const ways = {
          Back: () => popup(page).getByRole("button", { name: "Back" }).click(),
          Escape: () => page.keyboard.press("Escape"),
          "the close button": () =>
            popup(page).getByRole("button", { name: "Close search" }).click(),
          "the back button": async () => {
            await page.goBack();
          },
        };
        for (const [way, close] of Object.entries(ways)) {
          await openDetails(page);
          await openAlbum(page);
          await expect(name(page), way).toHaveText("Blue");
          await close();
          await expect(popup(page), way).toBeHidden();
          expect(new URL(page.url()).hash, way).toBe(hash);
          await expect(
            page.locator('[data-tlid="2"] [data-details]'),
            way,
          ).toBeFocused();
        }
      });
    });

    test.describe("on a large screen", () => {
      onlyOn("desktop");

      test("A folder uses the whole width where nothing stands beside", async ({
        page,
      }) => {
        await open(page, look);
        await openPopup(page);
        await listSources(page, ["Files"]);
        const width = async (selector: string) =>
          (await popup(page).locator(selector).first().boundingBox())!.width;
        const rows = {
          folders: [folder("Jazz")],
          tracks: songs(2),
          albums: [album("Origin")],
        };
        const half = (await list(page).boundingBox())!.width / 2;
        await answering(
          page,
          () => row(page, "Files").click(),
          ...folderLines(rows),
        );
        expect(await width(".search-folders li")).toBeGreaterThan(half * 1.8);
        expect(await width(".search-songs li")).toBeLessThan(half * 1.5);

        await answering(
          page,
          () => row(page, "Jazz").click(),
          ...folderLines({ folders: [folder("Sub")], tracks: songs(2) }),
        );
        expect(await width(".search-songs li")).toBeGreaterThan(half * 1.8);
      });

      test("Folders are used with the keyboard", async ({ page }) => {
        await open(page, look);
        await page.keyboard.press("/");
        await expect(field(page)).toBeFocused();
        await page.keyboard.press("ArrowDown");
        await answering(
          page,
          () => page.keyboard.press("Enter"),
          ...sourceLines(["Files", "Local media"]),
        );
        await page.keyboard.press("ArrowDown");
        await answering(
          page,
          () => page.keyboard.press("Enter"),
          ...folderLines({ folders: [folder("Jazz")] }),
        );
        await expect(name(page)).toHaveText("Files");

        await page.keyboard.press("Escape");
        await expect(name(page)).toHaveText("Folders");
        await page.keyboard.press("ArrowDown");

        await expect(focused(page)).toHaveText("Local media");
      });

      test("Browse folders is reached with the keyboard below the results", async ({
        page,
      }) => {
        await open(page, look);
        await openPopup(page);
        await submit(page, "mua");
        await answer(
          page,
          start(["local"]),
          answered("local", { tracks: songs(3) }),
          complete,
        );
        await drawn(page);
        for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown");
        await expect(focused(page)).toContainText("Song 3");

        await page.keyboard.press("ArrowDown");
        await expect(focused(page)).toHaveText("Browse folders");
        await answering(
          page,
          () => page.keyboard.press("Enter"),
          ...sourceLines(["Files"]),
        );
        await expect(name(page)).toHaveText("Folders");
        await page.keyboard.press("Escape");
        await expect(focused(page)).toHaveText("Browse folders");
        await page.keyboard.press("ArrowUp");

        await expect(focused(page)).toContainText("Song 3");
      });

      test("Results lead to the folders and back", async ({ page }) => {
        await open(page, look);
        await openPopup(page);
        await submit(page, "mua");
        await answer(
          page,
          start(["local"]),
          answered("local", { tracks: songs(30), albums: [album("Origin")] }),
          complete,
        );
        await drawn(page);
        await page.keyboard.press("2");
        await page.keyboard.press("End");
        const atEnd = () =>
          list(page).evaluate(
            (element) =>
              element.scrollHeight - element.clientHeight - element.scrollTop,
          );
        await expect.poll(atEnd).toBeLessThan(1);
        const read = await scrollTop(page);
        // Not the list itself, which has the focus first and holds the row.
        const browse = popup(page)
          .locator("[data-pick]:focus")
          .filter({ hasText: "Browse folders" });
        for (let i = 0; i < 40 && (await browse.count()) === 0; i++) {
          await page.keyboard.press("ArrowDown");
        }
        await answering(
          page,
          () => page.keyboard.press("Enter"),
          ...sourceLines(["Files"]),
        );
        const before = await asked(page);

        await page.keyboard.press("Escape");

        await expect(popup(page).getByText("Song 30")).toBeAttached();
        await expect(
          popup(page).getByRole("button", { name: "Songs", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        await expect.poll(() => scrollTop(page)).toBe(read);
        expect(await asked(page)).toBe(before);
      });
    });

    for (const way of ["answers", "fails", "is stopped"]) {
      test(`Browse folders does not move under a finger when the last source ${way}`, async ({
        page,
      }) => {
        await open(page, look);
        await openPopup(page);
        await submit(page, "mua");
        await answer(
          page,
          start(["local", "tube"]),
          answered("local", { tracks: songs(1) }),
        );
        await drawn(page);
        const browse = row(page, "Browse folders");
        await expect(browse).toHaveCount(0);
        await expect(row(page, "Playlists")).toHaveCount(0);
        await expect(popup(page).locator(".search-waiting")).toBeAttached();

        if (way === "is stopped") {
          await popup(page).getByRole("button", { name: "Stop" }).click();
        } else {
          const status = way === "fails" ? "failed" : "done";
          await answer(
            page,
            answered(
              "tube",
              { tracks: songs(way === "fails" ? 0 : 2) },
              status,
            ),
            complete,
          );
        }

        await expect(browse).toHaveCount(1);
        const last = await list(page).evaluate(
          (element) => element.lastElementChild!.textContent,
        );
        expect(last).toBe("Browse foldersPlaylists");
        const place = await browse.boundingBox();
        // Long enough for anything that would still come.
        await page.waitForTimeout(300);
        expect(await browse.boundingBox()).toEqual(place);
      });
    }

    test("the row below a message keeps the room of the plate", async ({
      page,
    }) => {
      await open(page, look);
      await openPopup(page);
      const room = () =>
        list(page).evaluate((element) =>
          parseFloat(getComputedStyle(element).paddingBottom),
        );
      // The hint is the last thing on the start page: it needs no room below.
      expect(await room()).toBe(0);
      await submit(page, "mua");
      await answer(
        page,
        start(["local"]),
        answered("local", { tracks: songs(1) }),
        complete,
      );
      await popup(page)
        .getByRole("button", { name: "Artists", exact: true })
        .click();
      await expect(popup(page).getByText("No artists here.")).toBeVisible();

      expect(await room()).toBeGreaterThanOrEqual(72);
    });

    test("a page from the details has the focus in the list", async ({
      page,
    }) => {
      await open(page, look, queueHash(look));
      await openDetails(page);

      await openAlbum(page);

      await expect(list(page)).toBeFocused();
    });

    test(
      "No odd name breaks a library page",
      { tag: "@edge" },
      async ({ page }) => {
        test.slow();
        test.setTimeout(180_000);
        await open(page, look);
        const odd = Object.values(oddTracks);
        const names = odd.map(({ title }) => title);
        const rows = {
          folders: names.map((title, i) =>
            folder(title, { uri: `s0:folder:${String(i)}` }),
          ),
          tracks: odd.map(({ uri, title, artists, album, lengthMs }) =>
            track(uri, {
              title,
              artists,
              album,
              lengthMs,
              // So that an unfolded song has its ways, to be checked too.
              albumUri: "local:album:x",
              artistUris: artists.map((_, n) => `local:artist:${String(n)}`),
            }),
          ),
          artists: odd.map(({ artists, title }, i) =>
            artist(artists.join(", ") || title, {
              uri: `s0:artist:${String(i)}`,
            }),
          ),
          albums: odd.map((item, i) =>
            album(item.album ?? item.title, {
              uri: `s0:album:${String(i)}`,
              artists: item.artists,
            }),
          ),
        };
        const check = async (where: string) => {
          expect.soft(await layoutProblems(page), where).toEqual([]);
        };
        /** Rows that are scrolled away are not laid out, so lay out all. */
        await page.addStyleTag({
          content:
            ".search-song, .search-item { content-visibility: visible !important }",
        });

        await openPopup(page);
        for (const text of names.slice(0, 8)) {
          await submit(page, text);
          await answer(page, start(["s0"]), answered("s0"), complete);
        }
        await popup(page).getByRole("button", { name: "Clear search" }).click();
        await drawn(page);
        await check("start page");
        await listSources(page, names);
        await check("sources");
        await answering(
          page,
          () => popup(page).locator(".search-item button").first().click(),
          ...folderLines(rows),
        );
        await check("folder");
        await popup(page)
          .locator("button[aria-expanded]")
          .evaluateAll((buttons) => {
            for (const button of buttons) (button as HTMLElement).click();
          });
        await drawn(page);
        await check("folder, unfolded");

        // Each name at the head of a folder, with the line and buttons.
        for (const [i, title] of names.entries()) {
          await answering(
            page,
            () => popup(page).locator(".search-folders button").nth(i).click(),
            ...folderLines({ tracks: songs(100), folders: [folder(title)] }),
          );
          await check(`head of folder ${String(i)}`);
          await popup(page).getByRole("button", { name: "Back" }).click();
          // Not `expect`: on a long page each look in vain holds the page up.
          await popup(page)
            .locator(".search-folders li")
            .nth(names.length - 1)
            .waitFor();
        }
      },
    );

    test(
      "No odd name breaks a library page: a song's details and its album",
      { tag: "@edge" },
      async ({ page }) => {
        test.slow();
        test.setTimeout(180_000);
        await open(page, look);
        const many = [..."IMWabcdefghij"];
        const songsOfDetails = [
          ...Object.values(oddTracks),
          entry(0, { artists: many, album: "W" }),
        ];
        for (const [i, item] of songsOfDetails.entries()) {
          const current: Entry = {
            ...item,
            tlid: 100 + i,
            albumUri: "local:album:x",
            artistUris: item.artists.map((_, n) =>
              n % 2 ? null : `local:artist:${String(n)}`,
            ),
          };
          await push(page, playing(current));
          await drawn(page);
          await page.locator('[data-slot="song"] button').first().click();
          const details = page.getByRole("dialog", { name: "Song details" });
          await expect(details).toBeVisible();
          expect
            .soft(await layoutProblems(page), `details ${String(i)}`)
            .toEqual([]);
          const links = details.locator(".search-link");
          if (current.album && (await links.count()) > 0) {
            await answering(
              page,
              () => links.last().click(),
              start(["local"]),
              answered("local", { tracks: songs(2) }),
            );
            expect
              .soft(await layoutProblems(page), `album ${String(i)}`)
              .toEqual([]);
            await popup(page)
              .getByRole("button", { name: "Close search" })
              .click();
            await expect(popup(page)).toBeHidden();
          } else {
            await details.getByRole("button", { name: "Close" }).click();
          }
        }
      },
    );

    test(
      "Every control of a library page can be tapped",
      { tag: "@edge" },
      async ({ page, hasTouch }) => {
        test.skip(!hasTouch, "only where the screen is touched");
        test.slow();
        await open(page, look);
        const current = entry(1, {
          artists: [..."IMWabcdefghij"],
          album: "V",
          albumUri: "local:album:v",
          artistUris: ["local:artist:i"],
        });
        await push(page, playing(current));
        await drawn(page);
        await openPopup(page);
        expect(await tapProblems(page), "start page").toEqual([]);
        await listSources(page, ["a", "b"]);
        expect(await tapProblems(page), "sources").toEqual([]);
        await answering(
          page,
          () => row(page, "a").click(),
          ...folderLines(mixed()),
        );
        await popup(page)
          .getByRole("button", { name: /^Song 1/ })
          .click();
        expect(await tapProblems(page), "folder").toEqual([]);
        await popup(page).getByRole("button", { name: "Close search" }).click();
        await expect(popup(page)).toBeHidden();
        await page.locator('[data-slot="song"] button').first().click();
        await expect(
          page.getByRole("dialog", { name: "Song details" }),
        ).toBeVisible();
        expect(await tapProblems(page), "details").toEqual([]);
        await openAlbum(page, "V");
        expect(await tapProblems(page), "album").toEqual([]);
      },
    );

    test("Every library page is readable and accessible", async ({ page }) => {
      await open(page, look, queueHash(look));
      const check = async (where: string) => {
        await page.waitForFunction(() => document.getAnimations().length === 0);
        await expect(page.locator("dialog[open]")).toBeVisible();
        expect.soft(await contrastProblems(page), where).toEqual([]);
      };
      await openDetails(page);
      // It is in the top layer, but the contrast check does not know that.
      await page.addStyleTag({ content: "dialog:modal { z-index: 1000 }" });
      await check("details");
      await openAlbum(page);
      // Axe cannot judge a row that is half scrolled away.
      await check("album");
      await popup(page).getByRole("button", { name: "Close search" }).click();
      await expect(popup(page)).toBeHidden();
      // In Pour on a phone, the sheet of the queue covers the player.
      await page.evaluate(() => {
        window.location.hash = "";
      });
      await openPopup(page);
      // With a recent search instead of the hint, which axe cannot judge on the
      // narrowest screen, with or without the row above it.
      await submit(page, "mua");
      await answer(page, start(["local"]), answered("local"), complete);
      await popup(page).getByRole("button", { name: "Clear search" }).click();
      await check("start page");
      await listSources(page);
      await check("sources");
      await answering(
        page,
        () => row(page, "Files").click(),
        ...folderLines({
          folders: [folder("Jazz")],
          tracks: songs(2),
        }),
      );
      await check("folder");
    });
  });
}
