/** The search popup of every look, in a real browser. */
import { expect, type Page, type Route, test } from "@playwright/test";

import type { State } from "../src/api/messages";
import type { TemplateId } from "../src/core/template.ts";
import { entry, snapshot, state } from "../src/test/messages.ts";
import { type OddTrack, oddTracks } from "../src/test/odd-music.ts";
import {
  album,
  answered,
  artist,
  complete,
  folder,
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

/** The list of sources, of which one can be chosen. */
const sources = (page: Page) =>
  popup(page).getByRole("combobox", { name: "Show results from" });

const pressEscape = async (page: Page) => {
  await page.keyboard.press("Escape");
};

/** Scrolled to the end, the last row lies above what floats over the list. */
async function expectLastRowAbovePlate(page: Page): Promise<void> {
  const toTheEnd = () =>
    list(page).evaluate((element) => {
      element.scrollTo({ top: element.scrollHeight, behavior: "instant" });
    });
  await toTheEnd();
  await drawn(page);
  // Rows that were not laid out change the height when they are.
  await toTheEnd();
  await drawn(page);

  const last = (await popup(page)
    .locator(".search-list li")
    .last()
    .boundingBox())!;
  const plate = (await popup(page)
    .locator(".search-notice > *")
    .first()
    .boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(plate.y + 0.5);
  expect(await layoutProblems(page)).toEqual([]);
}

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

  test(`${look}: Opening again after adding rings no result`, async ({
    page,
    hasTouch,
  }) => {
    test.skip(!hasTouch, "only where the screen is touched");
    await open(page, look);
    await openPopup(page);
    await submit(page, "mua");
    await answer(
      page,
      start(["local"]),
      answered("local", everything()),
      complete,
    );
    await popup(page)
      .getByRole("button", { name: "Add to queue: Song 1 of local" })
      .tap();
    await popup(page).getByRole("button", { name: "Close search" }).tap();
    await expect(popup(page)).toBeHidden();
    await openPopup(page);

    await expect(list(page)).toBeFocused();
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
            // Also the filter of the source that is still to answer. The rows
            // below the results come only when they are all there.
            .filter(
              (element) =>
                element.matches(".search-filter") ||
                !/tube|Browse folders|Playlists/.test(element.textContent),
            )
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
    await sources(page).selectOption("local");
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
      await expect(sources(page)).toHaveValue("local");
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
    const buttons = popup(page).getByRole("button", { name: /^Add to queue:/ });
    const spoken = popup(page).getByRole("status").nth(-1);
    for (const index of [4, 5, 6]) {
      // By a key: a click of the test would scroll to the button by itself.
      await buttons.nth(index).evaluate((button: HTMLElement) => {
        button.focus({ preventScroll: true });
      });
      await page.keyboard.press("Enter");
      await expect(spoken).toHaveText(
        `Added to the queue: Song ${String(index + 1)} of local`,
      );
      await expect(buttons.nth(index)).toBeFocused();
    }

    expect(await scrollTop(page)).toBe(read);
  });

  test(`${look}: Past the queue only from an unfolded song`, async ({
    page,
  }) => {
    await open(page, look);
    await searched(page);
    const jumps = popup(page)
      .locator(".search-song")
      .first()
      .getByRole("button", { name: /^Play (next|now): Song 1 of local/ });
    const add = popup(page).getByRole("button", {
      name: "Add to queue: Song 1 of local",
    });

    await expect(add).toBeVisible();
    await expect(jumps).toHaveCount(0);

    await popup(page)
      .getByRole("button", { name: /^Song 1 of local/ })
      .click();
    await expect(jumps).toHaveCount(2);
    // Not where a finger that means "+" may land.
    const plus = (await add.boundingBox())!;
    for (const jump of await jumps.all()) {
      const { y } = (await jump.boundingBox())!;
      expect(y - (plus.y + plus.height)).toBeGreaterThanOrEqual(8);
    }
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

/** The rows of songs that are wholly in the visible part of the list. */
const wholeSongs = (page: Page) =>
  list(page).evaluate((element) => {
    const shown = element.getBoundingClientRect();
    return [...element.querySelectorAll(".search-song")].filter((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return top >= shown.top - 0.5 && bottom <= shown.bottom + 0.5;
    }).length;
  });

/** Whether the first thing in the list is at its top. */
const atTheTop = async (page: Page) => {
  await drawn(page);
  expect(await scrollTop(page)).toBe(0);
};

/** Buttons with a word whose letters come closer than 8 px to their edge. */
const tightWords = (page: Page) =>
  popup(page)
    .locator(".search-word:visible")
    .evaluateAll((words) =>
      words.flatMap((word) => {
        const button = word.closest("button")!;
        // Only words, without a surface that has an edge.
        if (button.closest(".search-jumps")) return [];
        const range = document.createRange();
        range.selectNodeContents(word);
        const text = range.getBoundingClientRect();
        const own = button.getBoundingClientRect();
        const room = Math.min(text.left - own.left, own.right - text.right);
        return room >= 8
          ? []
          : [`${button.ariaLabel ?? ""}: ${room.toFixed(1)} px`];
      }),
    );

/** Rows whose text comes closer than 5 px to the row above or below. */
const tightRows = (page: Page) =>
  popup(page)
    .locator(".search-song:not([data-open])")
    .evaluateAll((rows) =>
      rows.flatMap((row) => {
        const own = row.getBoundingClientRect();
        const lines = [
          ...row.querySelectorAll(
            ".search-title, .search-by > span, .line-badge",
          ),
        ].map((line) => {
          // A shortened text has room above its letters that others overlap.
          const { top, bottom } = line.getBoundingClientRect();
          const { paddingTop } = getComputedStyle(line);
          return { top: top + parseFloat(paddingTop), bottom };
        });
        const above = Math.min(...lines.map(({ top }) => top)) - own.top;
        const below = own.bottom - Math.max(...lines.map((l) => l.bottom));
        return Math.min(above, below) >= 5
          ? []
          : [`${above.toFixed(1)} above, ${below.toFixed(1)} below`];
      }),
    );

const twoLines = () =>
  Array.from({ length: 8 }, (_, i) =>
    track(`local:${String(i + 1)}`, {
      title: `A title of song ${String(i + 1)} that is long enough for two lines of any phone, and then some more words for the desktop, where a line holds many more of them than on a phone`,
    }),
  );

for (const look of looks) {
  test(`${look}: A press that began in the field does not close the popup`, async ({
    page,
  }) => {
    await open(page, look);
    await searched(page);
    const box = (await field(page).boundingBox())!;
    const { width, height } = page.viewportSize()!;
    const ends = {
      "the filters": await popup(page)
        .getByRole("button", { name: "Songs", exact: true })
        .boundingBox(),
      "the list": await list(page).boundingBox(),
      // Only a large screen has something beside the dialog.
      ...(width >= 900 &&
        height >= 560 && {
          "beside the dialog": { x: 2, y: 2, width: 2, height: 2 },
        }),
    };
    for (const [end, to] of Object.entries(ends)) {
      await page.mouse.move(box.x + 40, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, {
        steps: 5,
      });
      await page.mouse.up();
      await drawn(page);
      await expect(popup(page), end).toBeVisible();
    }
  });

  test(`${look}: A chosen filter shows its list from the top`, async ({
    page,
    hasTouch,
  }) => {
    await open(page, look);
    await searched(page);
    await showAll(page);
    const kind = (name: string) =>
      popup(page).getByRole("button", { name, exact: true }).click();
    const ways = [
      () => kind("Songs"),
      () => sources(page).selectOption("local"),
      () => sources(page).selectOption(""),
      () => kind("All"),
    ];
    for (const choose of ways) {
      await scroll(page, 200, hasTouch);
      await choose();
      await atTheTop(page);
    }
  });

  test(`${look}: A list that is folded again keeps its heading in sight`, async ({
    page,
  }) => {
    await open(page, look);
    await openPopup(page);
    await submit(page, "mua");
    await answer(
      page,
      start(["local"]),
      answered("local", { tracks: many("local", 30) }),
      complete,
    );
    await popup(page)
      .getByRole("button", { name: "Show all 30 songs" })
      .click();
    await popup(page).getByRole("button", { name: "Show fewer songs" }).click();
    await drawn(page);

    await expect(
      popup(page).getByRole("heading", { name: "Songs · local" }),
    ).toBeInViewport();
  });

  test(
    `${look}: A low screen shows two whole songs`,
    { tag: "@edge" },
    async ({ page }) => {
      test.skip(page.viewportSize()!.height > 420, "only on a low screen");
      await open(page, look);
      await searched(page);
      // Past the heading.
      await list(page).evaluate((element) => {
        const row = element.querySelector(".search-song")!;
        element.scrollBy({
          top:
            row.getBoundingClientRect().top -
            element.getBoundingClientRect().top,
          behavior: "instant",
        });
      });
      await drawn(page);

      expect(await wholeSongs(page)).toBeGreaterThanOrEqual(2);
      expect(await layoutProblems(page)).toEqual([]);
    },
  );

  test(
    `${look}: The words of the add buttons have room around them`,
    { tag: "@edge" },
    async ({ page }) => {
      await open(page, look);
      await searched(page);
      await popup(page)
        .getByRole("button", { name: /^Song 1 of local/ })
        .click();
      await drawn(page);
      expect(await tightWords(page), "song").toEqual([]);
      await openItem(
        page,
        /^Absolution/,
        start(["local"]),
        answered("local", { tracks: many("x", 3) }),
        complete,
      );
      expect(await tightWords(page), "album").toEqual([]);
      expect(await layoutProblems(page)).toEqual([]);
    },
  );

  test(
    `${look}: A title of two lines has room in its row`,
    { tag: "@edge" },
    async ({ page }) => {
      await open(page, look);
      await openPopup(page);
      await submit(page, "mua");
      await answer(
        page,
        start(["local"]),
        answered("local", { tracks: twoLines() }),
        complete,
      );
      await drawn(page);

      expect(await tightRows(page)).toEqual([]);
    },
  );

  test(`${look}: Rows of songs start where the rest of the popup does`, async ({
    page,
  }) => {
    await open(page, look);
    await searched(page);
    const left = (selector: string) =>
      popup(page)
        .locator(selector)
        .first()
        .evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return Math.round(range.getBoundingClientRect().left);
        });
    const row = await popup(page)
      .locator(".search-song > :visible")
      .first()
      .evaluate((element) => Math.round(element.getBoundingClientRect().left));

    expect(row).toBe(await left(".search-heading > span"));
    // On a wider screen it stands beside the types.
    if (page.viewportSize()!.width < 640) {
      expect(row).toBe(await left(".search-note p > span"));
    }
  });

  test(`${look}: The choice of sources is apart from the types on a large screen`, async ({
    page,
  }) => {
    const { width, height } = page.viewportSize()!;
    test.skip(width < 900 || height < 560, "only on a large screen");
    await open(page, look);
    await searched(page);

    const kinds = (await popup(page)
      .getByRole("group", { name: "Show", exact: true })
      .boundingBox())!;
    const from = (await sources(page).boundingBox())!;

    expect(from.x - (kinds.x + kinds.width)).toBeGreaterThanOrEqual(24);
  });

  test(
    `${look}: Every state of the popup keeps its layout`,
    { tag: "@edge" },
    async ({ page }) => {
      test.slow();
      await open(page, look);
      const additions: Route[] = [];
      await page.route("**/api/queue/add", (route) => {
        additions.push(route);
      });
      /** Answer the addition that is number `count`, once it has arrived. */
      const answerAdd = async (count: number, status: number) => {
        await expect.poll(() => additions.length).toBe(count);
        await additions[count - 1]!.fulfill({ status });
      };
      const check = async (state: string) => {
        await drawn(page);
        expect.soft(await layoutProblems(page), state).toEqual([]);
      };
      const clear = () =>
        popup(page).getByRole("button", { name: "Clear search" }).click();
      const note = (text: string | RegExp) =>
        expect(popup(page).locator(".search-note p")).toHaveText(text);
      /** Search, once the request is under way. */
      const ask = async (text: string) => {
        const before = await page.evaluate(() => window.searches!.length);
        await submit(page, text);
        await page.waitForFunction((n) => window.searches!.length > n, before);
      };

      await openPopup(page);
      await check("hint");

      await ask("mua");
      await answer(
        page,
        start(["local", "tube"]),
        answered("local", { tracks: many("local", 2) }),
      );
      await expect(popup(page).locator(".search-waiting")).toBeAttached();
      await check("searching");
      await popup(page).getByRole("button", { name: "Stop" }).click();
      await note("Stopped before tube answered.");
      await check("stopped");
      await popup(page)
        .getByRole("button", { name: "Artists", exact: true })
        .click();
      await sources(page).selectOption("local");
      await expect(popup(page).getByText("No artists here.")).toBeVisible();
      await check("no artists");
      await popup(page)
        .getByRole("button", { name: "All", exact: true })
        .click();

      const add = popup(page).getByRole("button", {
        name: "Add to queue: Song 1 of local",
      });
      await add.click();
      await expect(add).toHaveAttribute("aria-busy", "true");
      await check("pending");
      await answerAdd(1, 204);
      await expect(add).not.toHaveAttribute("aria-busy");
      await check("added");
      await popup(page)
        .getByRole("button", { name: "Add to queue: Song 2 of local" })
        .click();
      await answerAdd(2, 502);
      await expect(
        popup(page).getByText("That did not work. Try again."),
      ).toBeVisible();
      await check("message");

      await clear();
      await expect(popup(page).getByText("Recent searches")).toBeVisible();
      await check("recent");

      await ask("lost");
      await page.evaluate(() => {
        window.searches!.at(-1)!.breakOff();
      });
      await note("No connection to Mopidy Coffee.");
      await check("lost");

      await submit(page, "(");
      await note("There is nothing to search for in this text.");
      await check("invalid");

      await ask("nothing");
      await answer(page, start(["local"]), answered("local"), complete);
      await note("Nothing was found.");
      await check("nothing found");

      await ask("https://youtube.com/playlist?list=y");
      await answer(
        page,
        start(["tube"], true),
        answered("tube", { tracks: many("tube", 3) }),
        complete,
      );
      await expect(
        popup(page).getByRole("button", {
          name: "Add all to queue: this link",
        }),
      ).toBeVisible();
      await check("link");
      await popup(page)
        .getByRole("button", { name: "More for this link" })
        .click();
      await expect(
        popup(page).getByRole("button", { name: "Play now: this link" }),
      ).toBeVisible();
      await check("more for a link");
    },
  );

  test(`${look}: A popup that the browser closed by itself opens again`, async ({
    page,
  }) => {
    await open(page, look);
    await searched(page);
    await openItem(
      page,
      /^Absolution/,
      start(["local"]),
      answered("local", { tracks: many("x", 3) }),
      complete,
    );

    // As Android's back gesture may, without asking the page.
    await page.locator("dialog").evaluate((dialog: HTMLDialogElement) => {
      dialog.close();
    });

    await expect(popup(page).getByText("Song 1 of local")).toBeVisible();
  });

  test(`${look}: Recent searches are offered on the next visit`, async ({
    page,
  }) => {
    await open(page, look);
    await openPopup(page);
    for (const text of ["mua", "queen", "Mua"]) {
      await submit(page, text);
      await answer(page, start(["local"]), answered("local"), complete);
    }

    await pressEscape(page);
    await expect(popup(page)).toBeHidden();

    await page.reload();
    await push(page, playing());
    await drawn(page);
    await openPopup(page);

    // Of the list below this heading: "Browse folders" is in one above it.
    await expect(
      popup(page).getByRole("heading", { name: "Recent searches" }),
    ).toBeVisible();
    await expect(
      popup(page)
        .locator(".search-recent")
        .getByRole("list")
        .getByRole("button"),
    ).toHaveText(["Mua", "queen"]);
  });

  test(`${look}: A message does not cover the last row`, async ({ page }) => {
    await open(page, look);
    await page.route("**/api/queue/add", (route) =>
      route.fulfill({ status: 502 }),
    );
    await searched(page);
    await showAll(page);
    await popup(page)
      .getByRole("button", { name: "Add to queue: Song 1 of local" })
      .click();
    const message = popup(page).getByText("That did not work. Try again.");
    await expect(message).toBeVisible();
    await expectLastRowAbovePlate(page);
  });

  test(`${look}: An offer to undo does not cover the last row`, async ({
    page,
  }) => {
    await open(page, look, "#/");
    const queue = [entry(1), entry(2), entry(3)];
    await push(page, playing(queue[0], { queue }));
    await page.route("**/api/queue/remove", (route) =>
      route.fulfill({ json: { undo: "1" } }),
    );
    // Pour has its queue in a sheet on a small screen.
    const link = page.getByRole("link", { name: /^Queue/ });
    const sheet = await link.isVisible();
    if (sheet) await link.click();
    await page.getByRole("button", { name: "Remove Song 3" }).click();
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    if (sheet) {
      await page.getByRole("button", { name: "Close queue" }).click();
    }

    await searched(page);
    await showAll(page);

    await expect(
      popup(page).getByRole("button", { name: "Undo" }),
    ).toBeVisible();
    await expectLastRowAbovePlate(page);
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

async function oddSearch(
  page: Page,
  folders: Record<string, unknown>[] = [],
): Promise<void> {
  await openPopup(page);
  await submit(page, "odd");
  const rows = oddRows();
  await answer(
    page,
    lineOfSources(),
    answered("local", { ...rows, folders }),
    // So that the long name is also drawn in a heading and in a song.
    answered("tube", { tracks: many("tube", 3) }),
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

/**
 * Open every row whose text is shortened, and expect its name in full at the
 * head of what is opened. Returns how many texts were shortened.
 */
async function namesAreWholeWhenOpened(
  page: Page,
  afterBack: () => Promise<unknown>,
): Promise<number> {
  const items = popup(page).locator(".search-item");
  const count = await items.count();
  let shortened = 0;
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
    await afterBack();
  }
  return shortened;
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

      await expect(
        popup(page).getByRole("heading", { name: `Songs · ${LONG_SOURCE}` }),
      ).toBeAttached();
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
      await sources(page).selectOption({ index: 2 });
      await expect(sources(page).locator("option:checked")).toContainText(
        LONG_SOURCE,
      );
      await drawn(page);
      await check("other-source");
      await sources(page).selectOption("");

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
    await oddSearch(
      page,
      Object.values(oddTracks).map(({ title }, i) =>
        folder(title, { uri: `fake:folder:${String(i)}` }),
      ),
    );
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
      for (const text of texts) {
        // Unfolded, each artist has a place of their own.
        const { artists = [text] } =
          Object.values(oddTracks).find(
            ({ artists }) => artists.join(", ") === text,
          ) ?? {};
        for (const part of artists) {
          expect.soft(full, `row ${String(i)}`).toContain(part);
        }
      }
      expect
        .soft(await shortenedTexts(page, mark), `row ${String(i)}`)
        .toEqual([]);
      await row.locator("button[aria-expanded]").click();
    }
    // The names of folders, artists, albums and playlists are whole once they
    // are opened.
    shortened += await namesAreWholeWhenOpened(page, async () => {
      await unfoldLists(page);
      await layOutAll(page);
    });
    await popup(page).getByRole("button", { name: "Clear search" }).click();
    const before = await page.evaluate(() => window.searches!.length);
    await popup(page)
      .locator(".search-item")
      .getByRole("button", { name: "Playlists" })
      .click();
    await page.waitForFunction((n) => window.searches!.length > n, before);
    await answer(
      page,
      start(["local"]),
      answered("local", {
        albums: Object.values(oddTracks).map(({ title }, i) =>
          album(title, {
            uri: `fake:playlist:${String(i)}`,
            artists: [],
            trackCount: null,
          }),
        ),
      }),
      complete,
    );
    await layOutAll(page);
    const inPlaylists = await namesAreWholeWhenOpened(page, () =>
      layOutAll(page),
    );
    expect(inPlaylists).toBeGreaterThan(0);
    shortened += inPlaylists;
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
    // Every scheme of the look came up.
    expect(seen.size).toBe(8);
  });
}
