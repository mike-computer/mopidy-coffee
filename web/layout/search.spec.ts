/** The search popup of every look, in a real browser. */
import { expect, type Page, test } from "@playwright/test";

import type { State } from "../src/api/messages";
import type { TemplateId } from "../src/core/template.ts";
import { entry, snapshot, state } from "../src/test/messages.ts";
import { type OddTrack, oddTracks } from "../src/test/odd-music.ts";
import {
  album,
  answered,
  artist,
  complete,
  start,
  track,
} from "../src/test/search-lines.ts";
import {
  boxes,
  contrastProblems,
  layoutProblems,
  moved,
  shortenedTexts,
  tapProblems,
} from "./checks.ts";
import { push } from "./player.ts";
import {
  answer,
  drawn,
  field,
  list,
  opener,
  openPage,
  openPopup,
  popup,
  scroll,
  scrollTop,
  submit,
} from "./search.ts";

const looks: TemplateId[] = ["pour", "line"];

const LONG_SOURCE = "AnUnreasonablyLongNameOfAMusicSourceWithoutAnySpaces";

function playing(current = entry(1), values: Partial<State> = {}) {
  return snapshot({
    state: state({
      playback: {
        state: "paused",
        current,
        positionMs: 61_000,
        streamTitle: null,
      },
      queue: [current],
      ...values,
    }),
  });
}

async function open(page: Page, look: TemplateId, hash = ""): Promise<void> {
  await openPage(page, look, hash);
  await push(page, playing());
  await drawn(page);
}

const many = (source: string, count: number) =>
  Array.from({ length: count }, (_, i) =>
    track(`${source}:${String(i + 1)}`, {
      title: `Song ${String(i + 1)} of ${source}`,
    }),
  );

const everything = () => ({
  tracks: many("local", 12),
  artists: [artist("Muse"), artist("Mudhoney")],
  albums: [album("Absolution"), album("Origin")],
});

/** Open the popup, and search with the answer of two sources. */
async function searched(page: Page): Promise<void> {
  await openPopup(page);
  await submit(page, "mua");
  await answer(
    page,
    start(["local", "tube"]),
    answered("local", everything()),
    answered("tube", { tracks: many("tube", 8) }),
    complete,
  );
  await expect(popup(page).getByText("Song 1 of tube")).toBeAttached();
  await drawn(page);
}

/** Show every song, so that there is much to scroll. */
async function showAll(page: Page): Promise<void> {
  await popup(page).getByRole("button", { name: "Show all 12 songs" }).click();
}

async function openItem(page: Page, name: RegExp, ...lines: unknown[]) {
  const before = await page.evaluate(() => window.searches!.length);
  // Not a song of the same name.
  const rows = popup(page).locator(".search-item");
  await rows.getByRole("button", { name }).first().click();
  await page.waitForFunction((n) => window.searches!.length > n, before);
  if (lines.length > 0) await answer(page, ...lines);
  await drawn(page);
}

const pressEscape = async (page: Page) => {
  await page.keyboard.press("Escape");
};

for (const look of looks) {
  test(`${look}: The popup does not move the page`, async ({
    page,
    hasTouch,
  }) => {
    await open(page, look, "#/");
    const queue = Array.from({ length: 30 }, (_, i) => entry(i + 1));
    await push(page, playing(queue[0], { queue }));
    await drawn(page);
    const first = await boxes(page);
    await searched(page);
    await showAll(page);
    await scroll(page, 200, hasTouch);
    await list(page).evaluate((element) => {
      element.scrollTo({ top: element.scrollHeight });
    });
    // Past the end, and on the parts that do not scroll.
    await scroll(page, -100, hasTouch);
    await scroll(page, 400, hasTouch);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await popup(page).getByRole("button", { name: "Close search" }).click();
    await expect(popup(page)).toBeHidden();
    await drawn(page);

    expect(moved(first, await boxes(page))).toEqual([]);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test(`${look}: The field is ready for typing`, async ({ page, hasTouch }) => {
    await open(page, look);
    await openPopup(page);
    await expect(field(page)).toBeFocused();
    await submit(page, "mua");
    await answer(
      page,
      start(["local"]),
      answered("local", everything()),
      complete,
    );
    await pressEscape(page);
    await expect(popup(page)).toBeHidden();
    await openPopup(page);

    if (hasTouch) {
      // No keyboard covers the results.
      await expect(list(page)).toBeFocused();
    } else {
      await expect(field(page)).toBeFocused();
      expect(
        await field(page).evaluate(
          (input: HTMLInputElement) =>
            input.selectionEnd! - input.selectionStart!,
        ),
      ).toBe(3);
    }
  });

  test(`${look}: Every way of closing leads back`, async ({ page }) => {
    await open(page, look, "#/");
    const { width, height } = page.viewportSize()!;
    const ways = {
      Escape: () => pressEscape(page),
      "the close button": () =>
        popup(page).getByRole("button", { name: "Close search" }).click(),
      "the back button": async () => {
        await page.goBack();
      },
      // Only a large screen has something beside the dialog.
      ...(width >= 900 &&
        height >= 560 && {
          "a press beside it": () => page.mouse.click(5, 5),
        }),
    };
    for (const [way, close] of Object.entries(ways)) {
      await openPopup(page);
      await close();
      await expect(popup(page), way).toBeHidden();
      await expect(page, way).toHaveURL(/\/#\/$/);
      await expect(opener(page), way).toBeFocused();
    }
  });

  test(`${look}: Esc leads back one step at a time`, async ({ page }) => {
    await open(page, look);
    await searched(page);
    await openItem(
      page,
      /^Muse/,
      start(["local"]),
      answered("local", { albums: [album("Absolution")] }),
      complete,
    );
    await openItem(
      page,
      /^Absolution/,
      start(["local"]),
      answered("local", { tracks: many("x", 3) }),
      complete,
    );
    // A browser lets a page refuse to close only once for each press of the
    // user, so the pause is part of the test.
    const escape = async () => {
      await page.waitForTimeout(1_000);
      await pressEscape(page);
    };

    await escape();
    await expect(
      popup(page).getByText("Artist", { exact: true }),
    ).toBeVisible();
    await escape();
    await expect(popup(page).getByText("Song 1 of local")).toBeVisible();
    await escape();
    await expect(popup(page)).toBeHidden();

    await openPopup(page);
    await expect(popup(page).getByText("Song 1 of local")).toBeVisible();
  });

  test(`${look}: Pressing Escape several times does not leave the page`, async ({
    page,
  }) => {
    await page.goto("about:blank");
    await open(page, look);
    await openPopup(page);

    for (let i = 0; i < 3; i++) await pressEscape(page);

    await expect(popup(page)).toBeHidden();
    await expect(page.locator('[data-slot="song"]')).toBeAttached();
    expect(new URL(page.url()).protocol).toBe("http:");
  });

  test(`${look}: Reopening shows the last results`, async ({
    page,
    hasTouch,
  }) => {
    await open(page, look);
    await searched(page);
    await popup(page)
      .getByRole("button", { name: "Songs", exact: true })
      .click();
    await scroll(page, 150, hasTouch);
    const read = await scrollTop(page);
    expect(read).toBeGreaterThan(50);
    await pressEscape(page);
    await expect(popup(page)).toBeHidden();

    await openPopup(page);

    await expect(field(page)).toHaveValue("mua");
    await expect(
      popup(page).getByRole("button", { name: "Songs", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(await scrollTop(page)).toBe(read);
  });

  test(`${look}: Results on the screen stay where they are`, async ({
    page,
  }) => {
    await open(page, look);
    await openPopup(page);
    await submit(page, "mua");
    await answer(
      page,
      start(["local", "tube"]),
      answered("local", everything()),
    );
    await expect(popup(page).getByText("Song 1 of local")).toBeVisible();
    await drawn(page);
    const places = () =>
      popup(page)
        .locator(".search-filter, .search-song, .search-item, .search-head")
        .evaluateAll((elements) =>
          elements
            .filter((element) => !element.textContent.includes("tube"))
            .map((element) => {
              const { x, y, width, height } = element.getBoundingClientRect();
              return [x, y, width, height].map(Math.round).join(" ");
            }),
        );
    const first = await places();
    expect(first.length).toBeGreaterThan(8);

    await answer(page, answered("tube", { tracks: many("tube", 8) }), complete);
    await expect(popup(page).getByText("Song 1 of tube")).toBeAttached();
    await drawn(page);

    expect(await places()).toEqual(first);
  });

  test(`${look}: Going back returns to the same place`, async ({
    page,
    hasTouch,
  }) => {
    await open(page, look);
    await searched(page);
    await popup(page)
      .getByRole("button", { name: /^local/ })
      .click();
    // More than fills the popup of the largest screen.
    await showAll(page);
    await popup(page)
      .getByRole("button", { name: /^Mudhoney/ })
      .scrollIntoViewIfNeeded();
    await scroll(page, 40, hasTouch);
    const read = await scrollTop(page);
    expect(read).toBeGreaterThan(20);

    const ways = [
      () => popup(page).getByRole("button", { name: "Back" }).click(),
      () => pressEscape(page),
      async () => {
        await page.goBack();
      },
    ];
    for (const back of ways) {
      await openItem(
        page,
        /^Mudhoney/,
        start(["local"]),
        answered("local", { tracks: many("x", 2) }),
        complete,
      );
      expect(await scrollTop(page)).toBe(0);
      const asked = await page.evaluate(() => window.searches!.length);
      await back();
      await expect(popup(page).getByText("Song 1 of local")).toBeAttached();
      await expect.poll(() => scrollTop(page)).toBe(read);
      expect(await page.evaluate(() => window.searches!.length)).toBe(asked);
      await expect(
        popup(page).getByRole("button", { name: /^local/ }),
      ).toHaveAttribute("aria-pressed", "true");
    }
  });

  test(`${look}: Songs are added without losing the place`, async ({
    page,
    hasTouch,
  }) => {
    await open(page, look);
    await searched(page);
    await showAll(page);
    await scroll(page, 120, hasTouch);
    const read = await scrollTop(page);
    const buttons = popup(page).getByRole("button", { name: /^Add to end:/ });
    const spoken = popup(page).getByRole("status").nth(-1);
    for (const index of [4, 5, 6]) {
      // By a key: a click of the test would scroll to the button by itself.
      await buttons.nth(index).evaluate((button: HTMLElement) => {
        button.focus({ preventScroll: true });
      });
      await page.keyboard.press("Enter");
      await expect(spoken).toHaveText(
        `Added to the end: Song ${String(index + 1)} of local`,
      );
      await expect(buttons.nth(index)).toBeFocused();
    }

    expect(await scrollTop(page)).toBe(read);
  });

  test(`${look}: a playing song shows as added in the queue`, async ({
    page,
  }) => {
    await open(page, look);
    await searched(page);

    await push(page, playing(entry(1, { uri: "local:2" })));

    await expect(popup(page).getByText("In queue")).toBeVisible();
    expect(await layoutProblems(page)).toEqual([]);
  });
}

/** Every odd track as a song, an artist and an album. */
function oddRows() {
  const all = Object.values(oddTracks);
  const row = (odd: OddTrack, i: number) => ({
    uri: odd.uri,
    title: odd.title,
    artists: odd.artists,
    album: odd.album,
    lengthMs: odd.lengthMs,
    key: i,
  });
  return {
    tracks: all.map(row),
    artists: all.map((odd, i) => ({
      uri: `fake:artist:${String(i)}`,
      name: odd.artists.join(", ") || odd.title,
    })),
    albums: all.map((odd, i) => ({
      uri: `fake:album:${String(i)}`,
      name: odd.album ?? odd.title,
      artists: odd.artists,
      trackCount: 3,
    })),
  };
}

const lineOfSources = () => {
  const message = start(["local", "tube"]);
  message.sources[1]!.name = LONG_SOURCE;
  return message;
};

async function oddSearch(page: Page): Promise<void> {
  await openPopup(page);
  await submit(page, "odd");
  const rows = oddRows();
  await answer(
    page,
    lineOfSources(),
    answered("local", rows),
    answered("tube", {}, "timed_out"),
    complete,
  );
  await expect(popup(page).getByText("Black Coffee").first()).toBeVisible();
  await drawn(page);
}

/** Show the whole of every list. */
async function unfoldLists(page: Page): Promise<void> {
  const more = popup(page).getByRole("button", { name: /^Show all/ });
  while ((await more.count()) > 0) await more.first().click();
}

async function unfoldRows(page: Page): Promise<void> {
  await popup(page)
    .locator("button[aria-expanded]")
    .evaluateAll((buttons) => {
      for (const button of buttons) (button as HTMLElement).click();
    });
  await drawn(page);
}

/** Rows that are scrolled away are not laid out, so lay out all of them. */
async function layOutAll(page: Page): Promise<void> {
  await page.addStyleTag({
    content:
      ".search-song, .search-item { content-visibility: visible !important }",
  });
  await drawn(page);
}

for (const look of looks) {
  test(
    `${look}: No odd result breaks the popup`,
    { tag: "@edge" },
    async ({ page }, { project }) => {
      test.slow();
      await open(page, look);
      await oddSearch(page);
      await layOutAll(page);
      const check = async (where: string) => {
        expect.soft(await layoutProblems(page), where).toEqual([]);
        await page.screenshot({
          path: `layout-screenshots/search-${look}-${project.name}-${where}.png`,
        });
      };

      await check("folded");
      await unfoldLists(page);
      await check("whole");
      await unfoldRows(page);
      await check("unfolded");
      for (const kind of ["Songs", "Artists", "Albums"]) {
        await popup(page)
          .getByRole("button", { name: kind, exact: true })
          .click();
        await drawn(page);
        await check(kind);
      }
      await popup(page)
        .getByRole("button", { name: "All", exact: true })
        .click();
      await popup(page)
        .getByRole("button", { name: new RegExp(`^${LONG_SOURCE}`) })
        .click();
      await drawn(page);
      await check("other-source");
      await popup(page).getByRole("button", { name: "All sources" }).click();

      const long = oddRows();
      const at = Object.keys(oddTracks).indexOf("very long");
      for (const [kind, name] of [
        ["artist", long.artists[at]!.name],
        ["album", long.albums[at]!.name],
      ] as const) {
        await openItem(
          page,
          new RegExp(`^${name.slice(0, 40)}`),
          lineOfSources(),
          answered("local", { tracks: long.tracks, albums: long.albums }),
          complete,
        );
        await check(`opened-${kind}`);
        await popup(page).getByRole("button", { name: "Back" }).click();
        await drawn(page);
      }
    },
  );

  test(
    `${look}: Every control of the popup can be tapped`,
    { tag: "@edge" },
    async ({ page, hasTouch }) => {
      test.skip(!hasTouch, "only where the screen is touched");
      test.slow();
      await open(page, look);
      await openPopup(page);
      expect(await tapProblems(page)).toEqual([]);
      await submit(page, "mua");
      await answer(
        page,
        start(["local", "tube"]),
        answered("local", everything()),
      );
      expect(await tapProblems(page), "searching").toEqual([]);
      await answer(page, answered("tube", {}, "failed"), complete);
      await popup(page)
        .getByRole("button", { name: /^Song 1 of local/ })
        .click();
      expect(await tapProblems(page), "results").toEqual([]);
      await openItem(
        page,
        /^Absolution/,
        start(["local"]),
        answered("local", { tracks: many("x", 3) }),
        complete,
      );
      expect(await tapProblems(page), "album").toEqual([]);
      await popup(page).getByRole("button", { name: "Back" }).click();
      await popup(page).getByRole("button", { name: "Clear search" }).click();
      expect(await tapProblems(page), "recent").toEqual([]);
    },
  );

  test(`${look}: Every shortened text of a search result is readable in full`, async ({
    page,
  }) => {
    test.slow();
    await open(page, look);
    await oddSearch(page);
    await unfoldLists(page);
    await layOutAll(page);
    const rows = popup(page).locator(".search-song");
    let shortened = 0;
    for (let i = 0; i < (await rows.count()); i++) {
      const row = rows.nth(i);
      const mark = `[data-checked="${String(i)}"]`;
      await row.evaluate((element, index) => {
        element.setAttribute("data-checked", String(index));
      }, i);
      const texts = await shortenedTexts(page, mark);
      shortened += texts.length;
      await row.locator("button[aria-expanded]").click();
      const full = (await row.textContent()) ?? "";
      for (const text of texts)
        expect.soft(full, `row ${String(i)}`).toContain(text);
      expect
        .soft(await shortenedTexts(page, mark), `row ${String(i)}`)
        .toEqual([]);
      await row.locator("button[aria-expanded]").click();
    }
    // The names of artists and albums are whole once they are opened.
    const items = popup(page).locator(".search-item");
    const count = await items.count();
    for (let i = 0; i < count; i++) {
      const item = items.nth(i);
      await item.evaluate((element, index) => {
        element.setAttribute("data-checked", `item${String(index)}`);
      }, i);
      const texts = await shortenedTexts(
        page,
        `[data-checked="item${String(i)}"]`,
      );
      if (texts.length === 0) continue;
      shortened += texts.length;
      await item.locator("button").click();
      const head = popup(page).locator(".search-opened");
      const full = (await head.textContent()) ?? "";
      // The first is the name; an album's artists follow it in its head.
      expect.soft(full, `item ${String(i)}`).toContain(texts[0]);
      expect.soft(await shortenedTexts(page, ".search-opened")).toEqual([]);
      await popup(page).getByRole("button", { name: "Back" }).click();
      await drawn(page);
      await unfoldLists(page);
      await layOutAll(page);
    }
    // A large screen shortens less, but some of the odd music on every one.
    expect(shortened).toBeGreaterThan(10);
  });

  test(`${look}: Every state of the popup has enough contrast`, async ({
    page,
  }) => {
    test.slow();
    await open(page, look);
    const sources = ["local", "spotify", "youtube", "soundcloud", "other"];
    const seen = new Set<string>();
    const themeColour = page.locator('meta[name="theme-color"]');
    for (let i = 0; i < 40; i++) {
      const uri = `${sources[i % sources.length]!}${i < 5 ? "" : String(i)}:1`;
      await push(
        page,
        playing(entry(i + 1, { uri, album: `Album ${String(i)}` })),
      );
      await drawn(page);
      const colour = (await themeColour.getAttribute("content"))!;
      if (seen.has(colour)) continue;
      seen.add(colour);
      await page.waitForFunction(() => document.getAnimations().length === 0);
      await openPopup(page);
      await submit(page, `colour ${String(i)}`);
      // A few ordinary songs that fit: axe cannot judge a letter on its own
      // or a row that is half scrolled away.
      await answer(
        page,
        start(["local", "tube"]),
        answered("local", {
          tracks: [track("local:1", { title: "Black Coffee" })],
        }),
        answered("tube", {}, "failed"),
        complete,
      );
      await expect(popup(page).getByText("Black Coffee")).toBeVisible();
      await page.waitForFunction(() => document.getAnimations().length === 0);
      expect.soft(await contrastProblems(page), `${colour} folded`).toEqual([]);
      await popup(page)
        .getByRole("button", { name: /^Black Coffee/ })
        .click();
      await drawn(page);
      expect
        .soft(await contrastProblems(page), `${colour} unfolded`)
        .toEqual([]);
      await pressEscape(page);
      await expect(popup(page)).toBeHidden();
    }
    expect(seen.size).toBeGreaterThan(3);
  });
}
