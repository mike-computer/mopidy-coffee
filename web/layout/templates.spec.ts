/**
 * The layouts of the looks, in a real browser: design.md, decision 8. Each
 * screen is loaded once, and then gets one odd track or queue after another.
 */
import { expect, type Page, test } from "@playwright/test";

import type { State } from "../src/api/messages";
import type { TemplateId } from "../src/core/template.ts";
import { entry, snapshot, state } from "../src/test/messages.ts";
import {
  oddQueues,
  type OddTrack,
  oddTracks,
  vietnameseLetters,
} from "../src/test/odd-music.ts";
import {
  boxes,
  contrastProblems,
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
import { installPlayer, push, showAll } from "./player.ts";

type Look = {
  family: string;
  /** From this width on, with 560 px of height, it is the desktop layout. */
  desktop: number;
  /** On small screens the queue is a sheet with a link and a close button. */
  sheet: boolean;
};

/** Every look, so that one without a row here does not compile. */
const looks: Record<TemplateId, Look> = {
  pour: {
    family: "Commissioner Variable",
    desktop: 1200,
    sheet: true,
  },
  line: { family: "Geologica Variable", desktop: 900, sheet: false },
};

/** The player's parts, which lie in different fixed layers. */
const PLAYER = "[data-player]";

const LONGEST_FAILURE = "No answer from Mopidy. It may still happen.";

/** Ten tracks whose screenshots are kept for review. */
const SHOWN = [
  "a plain song",
  "one character",
  "very long",
  "no spaces",
  "Vietnamese",
  "Arabic",
  "emoji",
  "only an address",
  "a live stream",
  "many artists",
];

function playing(
  current: OddTrack | null,
  queue: State["queue"] = current ? [current] : [],
  values: Partial<State> = {},
) {
  return snapshot({
    state: state({
      playback: {
        state: current ? "playing" : "stopped",
        current,
        positionMs: 61_000,
        streamTitle: current?.streamTitle ?? null,
      },
      queue,
      ...values,
    }),
  });
}

/** Wait until what was pushed is drawn. */
const drawn = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );

async function send(page: Page, message: unknown): Promise<void> {
  await push(page, message);
  await drawn(page);
}

async function open(page: Page, look: TemplateId, hash = ""): Promise<void> {
  await page.addInitScript((id) => {
    localStorage.setItem("mopidy-coffee.template", id);
  }, look);
  await installPlayer(page);
  await page.goto(`./${hash}`);
  await expect(page.locator('[data-slot="song"]')).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
}

const isDesktop = (page: Page, look: TemplateId) => {
  const { width, height } = page.viewportSize()!;
  return width >= looks[look].desktop && height >= 560;
};

const queueHeading = (page: Page) =>
  page.getByRole("heading", { name: "Queue", exact: true });
const queueLink = (page: Page) => page.getByRole("link", { name: /^Queue/ });
/** Line's count in the queue's heading. */
const currentLink = (page: Page) =>
  page.getByRole("link", { name: /show the current song$/ });
const closeQueue = (page: Page) =>
  page.getByRole("button", { name: "Close queue" });

/**
 * How far the queue's list is scrolled, or the page where the queue is a part
 * of it.
 */
function queueScroll(page: Page): Promise<number> {
  return page.evaluate(() => {
    let node = document.querySelector("[data-tlid]")!.parentElement!;
    while (
      node !== document.documentElement &&
      !(
        /auto|scroll/.test(getComputedStyle(node).overflowY) &&
        node.scrollHeight > node.clientHeight
      )
    ) {
      node = node.parentElement!;
    }
    return node.scrollTop;
  });
}

async function scrollQueueToStart(page: Page): Promise<void> {
  await page.locator("[data-tlid]").first().scrollIntoViewIfNeeded();
  await drawn(page);
}

/** The current entry is near the top of what shows the queue. */
async function expectAtCurrent(page: Page, tlid: number): Promise<void> {
  const row = page.locator(`[data-tlid="${String(tlid)}"]`);
  // Not quite 1: the scroll position is in whole pixels.
  await expect(row).toBeInViewport({ ratio: 0.99 });
  const below = await row.evaluate((element) => {
    let node = element.parentElement;
    while (node && node !== document.body) {
      const style = getComputedStyle(node);
      if (
        /auto|scroll/.test(style.overflowY) &&
        node.scrollHeight > node.clientHeight
      ) {
        break;
      }
      node = node.parentElement;
    }
    const top =
      node && node !== document.body ? node.getBoundingClientRect().top : 0;
    return element.getBoundingClientRect().top - top;
  });
  expect(below).toBeGreaterThanOrEqual(-1);
  expect(below).toBeLessThanOrEqual(40);
  // Where the heading of its group is shown, it is in sight too.
  const heading = page.getByRole("heading", { name: /^(Playing now|Paused)$/ });
  if ((await heading.boundingBox())!.height > 1) {
    await expect(heading).toBeInViewport({ ratio: 1 });
  }
}

const visit = (page: Page, hash: string) =>
  page.evaluate((to) => {
    window.location.hash = to;
  }, hash);

/** As a user does it: by the queue's link, or by its count. */
async function openQueue(page: Page, look: TemplateId): Promise<void> {
  await (looks[look].sheet ? queueLink(page) : currentLink(page)).click();
  await expect(queueHeading(page)).toBeFocused();
}

async function leaveQueue(page: Page, look: TemplateId): Promise<void> {
  if (looks[look].sheet) await closeQueue(page).click();
  else await visit(page, "#/");
}

/** Where Tab goes, as the part of the page that has the focus. */
async function tabbed(page: Page): Promise<string[]> {
  const places = new Set<string>();
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press("Tab");
    places.add(
      await page.evaluate(() => {
        const { activeElement } = document;
        if (!activeElement || activeElement === document.body) return "";
        return (
          activeElement
            .closest("[data-tlid], [aria-labelledby]:not(li), [data-slot]")
            ?.getAttribute("data-slot") ??
          (activeElement.closest("[data-tlid]") ? "entry" : null) ??
          (activeElement.closest("[aria-labelledby]") ? "queue" : "slab")
        );
      }),
    );
  }
  places.delete("");
  return [...places].sort();
}

const failures = (page: Page) => layoutProblems(page, { acrossLayers: PLAYER });

/** Let a press on "Next song" fail, and wait for the message. */
async function showFailedCommand(page: Page): Promise<void> {
  await send(page, playing(oddTracks["a plain song"]!));
  await page.route("**/api/playback/next", (route) =>
    route.fulfill({
      status: 504,
      json: { code: "mopidy_timeout", sent: true },
    }),
  );
  await page.getByRole("button", { name: "Next song" }).click();
  await expect(page.getByRole("status")).toHaveText(LONGEST_FAILURE);
  await drawn(page);
}

for (const look of Object.keys(looks) as TemplateId[]) {
  const { family, sheet } = looks[look];
  test(
    `${look}: no odd track breaks a layout`,
    { tag: "@edge" },
    async ({ page }, { project }) => {
      test.slow();
      const views = isDesktop(page, look) ? [""] : ["", "#/queue"];
      for (const view of views) {
        await open(page, look, view);
        for (const [name, track] of Object.entries(oddTracks)) {
          const queue = [track, { ...track, tlid: 1000 }];
          await send(page, playing(track, queue));
          const where = `${name} ${view || "player"}`;
          expect.soft(await failures(page), where).toEqual([]);
          if (SHOWN.includes(name)) {
            const file = `${look}-${project.name}-${view ? "queue" : "player"}-${name.replaceAll(" ", "-")}.png`;
            await page.screenshot({ path: `layout-screenshots/${file}` });
          }
          // The dialog of the details, over the same screen.
          if (name === "very long" || name === "many artists") {
            await page
              .locator('[data-slot="song"] button')
              .click({ position: { x: 5, y: 5 } });
            expect.soft(await failures(page), `details of ${name}`).toEqual([]);
            await page.getByRole("button", { name: "Close" }).last().click();
          }
        }
        await page.goto("about:blank");
      }
    },
  );

  test(`${look}: no odd queue breaks a layout`, async ({ page }) => {
    test.slow();
    const views = isDesktop(page, look) ? [""] : ["", "#/queue"];
    for (const view of views) {
      await open(page, look, view);
      const long = oddQueues["120 tracks"]!;
      for (const [order, options] of [
        ["shortened", state().options],
        ["shortened in random mode", { ...state().options, random: true }],
      ] as const) {
        await send(page, playing(long[60]!, long, { options }));
        expect.soft(await failures(page), `${order} ${view}`).toEqual([]);
      }
      for (const [name, queue] of Object.entries(oddQueues)) {
        const random = { repeat: false, random: true, single: false };
        const states = {
          "": playing(queue[0] ?? null, queue),
          "at the last": playing(queue.at(-1) ?? null, queue),
          "after the last": playing(null, queue, {
            playback: {
              state: "stopped",
              current: null,
              heard: queue.at(-1)?.tlid,
              positionMs: 0,
              streamTitle: null,
            },
          }),
          "in random mode": playing(queue[0] ?? null, queue, {
            options: { ...random, consume: false },
          }),
        };
        for (const [order, message] of Object.entries(states)) {
          await send(page, message);
          await showAll(page); // So that every track is drawn.
          expect
            .soft(await failures(page), `${name} ${order} ${view}`)
            .toEqual([]);
        }
      }
      await page.goto("about:blank");
    }
  });

  test(
    `${look}: at least two queue entries are visible`,
    { tag: "@edge" },
    async ({ page }) => {
      await open(page, look, "#/queue");
      const queue = Array.from({ length: 20 }, (_, i) => entry(i + 1));
      await send(page, playing(queue[0]!, queue));
      expect(await queueRoomProblems(page)).toEqual([]);

      await page.evaluate(() => window.sources?.at(-1)?.onerror?.());
      await expect(page.getByRole("status")).toHaveText("Reconnecting…");
      expect(await queueRoomProblems(page)).toEqual([]);
    },
  );

  test(`${look}: the queue opens at the current song`, async ({ page }) => {
    const queue = Array.from({ length: 60 }, (_, i) => entry(i + 1));
    const at = (index: number) => send(page, playing(queue[index]!, queue));

    // Opened by its address, before any state is known.
    await open(page, look, "#/queue");
    await at(50);
    await expectAtCurrent(page, 51);
    if (!isDesktop(page, look)) await expect(queueHeading(page)).toBeFocused();

    // Where the queue is below the player, the page opens at the player, and
    // the count in the queue's heading leads to the song, also a second time.
    if (!sheet) {
      await page.goto("about:blank");
      await open(page, look);
      await at(50);
      if (!isDesktop(page, look)) {
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
      }
      for (const time of ["first", "again"]) {
        await scrollQueueToStart(page);
        await currentLink(page).click();
        await drawn(page);
        await expectAtCurrent(page, 51);
        await expect(page, time).toHaveURL(/#\/queue$/);
      }
      // The last song has nothing after it, and still a way to it.
      await at(59);
      await scrollQueueToStart(page);
      await currentLink(page).click();
      await expect(page.locator('[data-tlid="60"]')).toBeInViewport({
        ratio: 0.99,
      });
      await at(50);
      await currentLink(page).click();
    }

    // Where the user has scrolled to, the list stays.
    await scrollQueueToStart(page);
    const read = await queueScroll(page);
    await at(51);
    await send(page, playing(queue[51]!, queue.slice(1)));
    expect(await queueScroll(page)).toBe(read);

    if (isDesktop(page, look)) return;
    // Every opening starts at the current song again.
    await leaveQueue(page, look);
    // Elsewhere, or focusing the heading again would not try to scroll to it.
    await page.locator(":focus").blur();
    await openQueue(page, look);
    await expectAtCurrent(page, 52);
  });

  test(
    `${look}: the focused control is not covered`,
    { tag: "@edge" },
    async ({ page }) => {
      const queue = Array.from({ length: 20 }, (_, i) => entry(i + 1));
      const views = sheet && !isDesktop(page, look) ? ["", "#/queue"] : [""];
      for (const view of views) {
        await open(page, look, view);
        await send(page, playing(queue[0]!, queue));
        // With the message, which takes its room too.
        await page.evaluate(() => window.sources?.at(-1)?.onerror?.());
        await expect(page.getByRole("status")).toHaveText("Reconnecting…");
        for (let i = 0; i < 24; i++) {
          await page.keyboard.press("Tab");
          expect.soft(await focusProblems(page), view).toEqual([]);
        }
        await page.goto("about:blank");
      }
    },
  );

  test(`${look}: changing the track does not move the controls`, async ({
    page,
  }) => {
    const views = isDesktop(page, look) ? [""] : ["", "#/queue"];
    for (const view of views) {
      await open(page, look, view);
      await send(page, playing(oddTracks["a plain song"]!));
      const first = await boxes(page);
      expect(Object.keys(first).length).toBeGreaterThan(3);
      for (const [name, track] of [
        ...Object.entries(oddTracks),
        ["nothing", null] as const,
      ]) {
        await send(page, playing(track));
        expect.soft(moved(first, await boxes(page)), name).toEqual([]);
      }
      await page.goto("about:blank");
    }
  });

  test(`${look}: a message does not move the controls`, async ({ page }) => {
    const views = isDesktop(page, look) ? [""] : ["", "#/queue"];
    const track = oddTracks["a plain song"]!;
    for (const view of views) {
      await open(page, look, view);
      const status = page.getByRole("status");
      await send(page, playing(track));
      const live = await boxes(page);
      const same = async (name: string) => {
        expect.soft(moved(live, await boxes(page)), name).toEqual([]);
        expect.soft(await failures(page), name).toEqual([]);
      };

      await send(page, { ...playing(track), busy: true });
      await expect(status).toHaveText("Mopidy is busy");
      await same("busy");

      await page.evaluate(() => window.sources?.at(-1)?.onerror?.());
      await expect(status).toHaveText("Reconnecting…");
      await same("reconnecting");

      await showFailedCommand(page);
      await same("a failed command");

      await page.goto("about:blank");
      await open(page, look, view);
      await expect(status).toHaveText("Connecting…");
      await drawn(page);
      const connecting = await boxes(page);
      await send(page, snapshot({ state: null }));
      await expect(status).toHaveText("Waiting for Mopidy…");
      expect.soft(moved(connecting, await boxes(page)), "waiting").toEqual([]);
      await send(page, playing(track));
      await expect(status).toHaveText("");
      // Without a state the queue's link and title's button are not there.
      expect.soft(moved(live, await boxes(page)), "live again").toEqual([]);
      await page.goto("about:blank");
    }
  });

  test(`${look}: a message is whole with a large root font`, async ({
    page,
  }) => {
    await open(page, look);
    await page.addStyleTag({ content: "html { font-size: 24px }" });
    const whole = async (name: string) => {
      const notice = '[data-slot="notice"]';
      expect.soft(await shortenedTexts(page, notice), name).toEqual([]);
      expect.soft(await failures(page), name).toEqual([]);
    };
    await send(page, { ...playing(oddTracks["a plain song"]!), busy: true });
    await whole("busy");
    await showFailedCommand(page);
    await whole("a failed command");
  });

  test(`${look}: every control can be tapped`, async ({ page, hasTouch }) => {
    test.skip(!hasTouch, "for touch screens");
    const long = oddTracks["very long"]!;
    const queue = [long, entry(2), entry(3)];

    await open(page, look);
    await send(page, playing(long, queue));
    expect.soft(await tapProblems(page), "player").toEqual([]);

    await page.locator('[data-slot="song"] button').click();
    expect.soft(await tapProblems(page), "song details").toEqual([]);
    await page.getByRole("button", { name: "Close" }).last().click();

    await page.getByRole("button", { name: "Change look" }).click();
    expect.soft(await tapProblems(page), "looks").toEqual([]);
    await page.getByRole("button", { name: "Close" }).last().click();

    await openQueue(page, look);
    expect.soft(await tapProblems(page), "queue").toEqual([]);

    await showFailedCommand(page);
    expect.soft(await tapProblems(page), "a failed command").toEqual([]);
  });

  test(
    `${look}: the move buttons and an offer overlap nothing`,
    { tag: "@edge" },
    async ({ page, hasTouch }) => {
      const long = oddTracks["very long"]!;
      const queue = [entry(1), { ...long, tlid: 2 }, entry(3), entry(4)];
      await open(page, look, "#/queue");
      await send(page, playing(queue[0]!, queue));
      await page.route("**/api/queue/remove", (route) =>
        route.fulfill({ json: { undo: "1" } }),
      );
      await page.getByRole("button", { name: "Remove Song 3" }).click();
      await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
      await page
        .getByRole("button", { name: `Move ${long.title}`, exact: true })
        .click();
      await drawn(page);

      expect(await failures(page)).toEqual([]);
      if (hasTouch) expect(await tapProblems(page)).toEqual([]);
    },
  );

  test(`${look}: a row that goes out of sight does not move the list`, async ({
    page,
  }) => {
    const queue = Array.from({ length: 60 }, (_, i) => entry(i + 1));
    const without = (...gone: number[]) =>
      queue.filter(({ tlid }) => !gone.includes(tlid));
    const remove = (tlid: number) =>
      page.getByRole("button", {
        name: `Remove Song ${String(tlid)}`,
        exact: true,
      });
    // In a grid the rows around can change places; the list still does not
    // go back to the focused button.
    const far = page.locator('[data-tlid="50"]');
    await open(page, look, "#/queue");
    await send(page, playing(queue[0]!, queue));
    await showAll(page);
    // As after "Remove": the focus is on the next row's button.
    await remove(2).focus();
    await send(page, playing(queue[0]!, without(2)));
    await expect(remove(3)).toBeFocused();

    // Somebody else removes that row while this user reads further down.
    await far.scrollIntoViewIfNeeded();
    await send(page, playing(queue[0]!, without(2, 3)));
    await expect(remove(4)).toBeFocused();
    await expect(remove(4)).not.toBeInViewport();

    // In consume mode it goes when the next song starts.
    await send(
      page,
      playing(queue[4]!, without(1, 2, 3, 4), {
        options: {
          repeat: false,
          random: false,
          single: false,
          consume: true,
        },
      }),
    );
    await expect(remove(5)).toBeFocused();
    await expect(remove(5)).not.toBeInViewport();
  });

  test(`${look}: after a row in sight has gone, the next one is in view`, async ({
    page,
  }) => {
    const queue = Array.from({ length: 60 }, (_, i) => entry(i + 1));
    await open(page, look, "#/queue");
    await send(page, playing(queue[0]!, queue));
    await showAll(page);
    const row = page.locator('[data-tlid="30"]');
    // Only its upper edge shows.
    await row.evaluate((element) => {
      element.scrollIntoView({ block: "end" });
      let node = element.parentElement;
      while (node && !/auto|scroll/.test(getComputedStyle(node).overflowY)) {
        node = node.parentElement;
      }
      (node ?? window).scrollBy(
        0,
        -element.getBoundingClientRect().height + 12,
      );
      element
        .querySelector<HTMLElement>("[data-remove]")!
        .focus({ preventScroll: true });
    });

    await send(
      page,
      playing(
        queue[0]!,
        queue.filter(({ tlid }) => tlid !== 30),
      ),
    );

    const heir = page.locator('[data-tlid="31"]');
    await expect(heir).toBeInViewport({ ratio: 0.99 });
  });

  test(
    `${look}: a command that is under way shows on its button`,
    { tag: "@edge" },
    async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await open(page, look, "#/queue");
      const queue = Array.from({ length: 6 }, (_, i) => entry(i + 1));
      await send(page, playing(queue[0]!, queue));
      // Never answered.
      await page.route("**/api/queue/*", () => undefined);
      for (const name of ["Shuffle", "Clear"]) {
        const button = page.getByRole("button", { name, exact: true });
        await button.click();
        await expect(button).toHaveAttribute("aria-busy", "true");
        // Something that is drawn moves: a hidden icon has no animation.
        expect
          .soft(
            await button.evaluate(
              (element) => element.getAnimations({ subtree: true }).length,
            ),
            name,
          )
          .toBeGreaterThan(0);
      }
    },
  );

  test(
    `${look}: a song that is stepped past the edge stays in view`,
    { tag: "@edge" },
    async ({ page }) => {
      const queue = Array.from({ length: 30 }, (_, i) => entry(i + 1));
      await open(page, look, "#/queue");
      await send(page, playing(queue[0]!, queue));
      // Never answered: the song is shown where it was put.
      await page.route("**/api/queue/*", () => undefined);
      await page
        .getByRole("button", { name: "Move Song 2", exact: true })
        .click();
      const row = page.locator('[data-tlid="2"]');
      const later = page.getByRole("button", {
        name: "Move Song 2 later",
        exact: true,
      });
      await later.focus();
      // More rows than any screen shows, also of five songs each.
      for (let i = 0; i < 27; i++) await page.keyboard.press("Enter");
      await drawn(page);

      await expect(row).toBeInViewport({ ratio: 0.99 });
      expect(await focusProblems(page)).toEqual([]);
    },
  );

  test(`${look}: the sliders are long enough to set and let the page scroll @edge`, async ({
    page,
  }) => {
    await open(page, look);
    await send(page, playing(oddTracks["a plain song"]!));

    for (const [name, least] of [
      ["Song position", 120],
      ["Volume", 110],
    ] as const) {
      const slider = page.getByRole("slider", { name });
      const box = (await slider.boundingBox())!;
      expect.soft(box.width, name).toBeGreaterThanOrEqual(least);
      // A finger that starts on a slider can still scroll the page.
      await expect.soft(slider, name).toHaveCSS("touch-action", "pan-y");
    }
  });

  test(`${look}: the focus ring of the position leaves the times free @edge`, async ({
    page,
  }) => {
    await open(page, look);
    await send(page, playing(oddTracks["a plain song"]!));

    const slider = page.getByRole("slider", { name: "Song position" });
    await slider.focus();

    const covered = await slider.evaluate((input) => {
      const style = getComputedStyle(input);
      const out =
        parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
      const ring = input.getBoundingClientRect();
      const times = input.parentElement!.querySelectorAll("span");
      return [...times].flatMap((time) => {
        const box = time.getBoundingClientRect();
        // Half a pixel of a line box holds no letters.
        const slack = out - 0.5;
        const overlaps =
          box.left < ring.right + slack &&
          box.right > ring.left - slack &&
          box.top < ring.bottom + slack &&
          box.bottom > ring.top - slack;
        return overlaps ? [time.textContent] : [];
      });
    });
    await expect(slider).toHaveCSS("outline-style", "solid");
    expect(covered).toEqual([]);
  });

  test(`${look}: every shortened text is readable in full`, async ({
    page,
  }) => {
    test.slow();
    await open(page, look, isDesktop(page, look) ? "" : "#/queue");
    let shortened = 0;
    for (const [name, track] of Object.entries(oddTracks)) {
      // The current entry and another one, both of this track.
      await send(page, playing(track, [track, { ...track, tlid: 1000 }]));
      const views = isDesktop(page, look) ? [""] : ["", "#/queue"];
      for (const view of views) {
        await page.evaluate((hash) => {
          window.location.hash = hash;
        }, view);
        await drawn(page);
        const texts = await shortenedTexts(page);
        shortened += texts.length;
        // Not the one line of the shrunk player, which shortens any title.
        if (!view && ["a plain song", "a middle-sized title"].includes(name)) {
          expect.soft(texts, name).not.toContain(track.title);
        }
        // The player's details have everything, also what is on air. The
        // entry's own have all that its row shows.
        const openers = [
          ['[data-slot="song"] button', "body"],
          ['[data-tlid="1000"] [data-details]', '[data-tlid="1000"]'],
        ] as const;
        for (const [selector, root] of openers) {
          const inside = await shortenedTexts(page, root);
          const opener = page.locator(selector);
          if (inside.length === 0 || !(await opener.isVisible())) continue;
          await opener.click();
          const dialog = page.getByRole("dialog");
          const full = (await dialog.textContent()) ?? "";
          for (const text of inside) {
            // The details give each artist a place of their own.
            const parts =
              text === track.artists.join(", ") ? track.artists : [text];
            for (const part of parts) {
              expect.soft(full, `${name} ${view}`).toContain(part);
            }
          }
          expect
            .soft(await shortenedTexts(page, "dialog"), `details of ${name}`)
            .toEqual([]);
          await dialog.getByRole("button", { name: "Close" }).click();
        }
      }
    }
    expect(shortened).toBeGreaterThan(10);
  });

  test(`${look}: every colour scheme has enough contrast`, async ({ page }) => {
    test.slow();
    await open(page, look);
    const sources = ["local", "spotify", "youtube", "soundcloud"];
    const tracks = Array.from({ length: 40 }, (_, i) =>
      entry(i + 1, {
        album: `Album ${String(i)}`,
        uri: `${sources[i] ?? `source${String(i)}`}:${String(i)}`,
      }),
    );
    const seen = new Set<string>();
    const themeColour = page.locator('meta[name="theme-color"]');
    for (const [i, track] of tracks.entries()) {
      await send(page, playing(track, [tracks[(i + 39) % 40]!, track]));
      const colour = (await themeColour.getAttribute("content"))!;
      if (seen.has(colour)) continue;
      seen.add(colour);
      // Past the fade from the colours before.
      await page.waitForFunction(() => document.getAnimations().length === 0);
      const check = async (view: string) => {
        expect
          .soft(await contrastProblems(page), `${colour} ${view}`)
          .toEqual([]);
      };
      // axe cannot judge a line that a dialog has half scrolled away, and does
      // not know that a modal dialog hides what is behind it. Neither changes
      // the dialog's colours: it gets a tall screen with nothing behind.
      const checkDialog = async (view: string) => {
        const screen = page.viewportSize()!;
        await page.setViewportSize({ width: screen.width, height: 1200 });
        const behind = await page.addStyleTag({
          content: "main { visibility: hidden !important }",
        });
        await check(view);
        await behind.evaluate((style: Element) => {
          style.remove();
        });
        await page.setViewportSize(screen);
        await page.getByRole("button", { name: "Close" }).last().click();
      };
      await check("player");
      await page.locator('[data-slot="song"] button').click();
      await checkDialog("song details");
      await page.getByRole("button", { name: "Change look" }).click();
      await checkDialog("looks");
      if (!isDesktop(page, look)) {
        await openQueue(page, look);
        await check("queue");
        await leaveQueue(page, look);
      }
    }
    expect(seen.size).toBe(8);
  });

  test(`${look}: only visible entries are laid out`, async ({ page }) => {
    await open(page, look, "#/queue");
    const queue = oddQueues["1000 tracks"]!.map((track) => ({
      ...track,
      title: `Track ${String(track.tlid)}`,
    }));
    await send(page, playing(queue[0]!, queue));
    await showAll(page);

    const laidOut = await laidOutEntries(page);
    expect(laidOut).toBeGreaterThan(1);
    expect(laidOut).toBeLessThan(100);

    const last = page.locator('[data-tlid="1000"]');
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    await expect(last).toContainText("Track 1000");
  });

  test(`${look}: the page requests nothing from other servers`, async ({
    page,
    baseURL,
  }) => {
    const elsewhere: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (/^(blob|data):$/.test(url.protocol)) return;
      if (url.origin !== new URL(baseURL!).origin) elsewhere.push(url.href);
    });
    await open(page, look);
    for (const track of Object.values(oddTracks)) {
      await send(page, playing(track));
    }
    await page.evaluate(() => document.fonts.ready);

    expect(elsewhere).toEqual([]);
  });

  test(`${look}: Vietnamese is drawn in the template's font`, async ({
    page,
  }) => {
    await open(page, look);
    await send(page, playing(oddTracks["every Vietnamese letter"]!));

    const title = page.locator('[data-slot="song"] h2');
    expect(
      await title.evaluate((element) => getComputedStyle(element).fontFamily),
    ).toContain(family);
    expect(await missingLetters(page, family, vietnameseLetters)).toEqual([]);
  });

  test(`${look}: reduced motion stops all movement`, async ({ page }) => {
    await open(page, look);
    await send(page, playing(entry(1, { album: "One" })));
    await push(page, playing(entry(2, { album: "Two" })));
    expect(await longAnimations(page)).toEqual([]);

    if (isDesktop(page, look)) return;
    await openQueue(page, look);
    expect(await longAnimations(page)).toEqual([]);
  });

  for (const reducedMotion of ["reduce", "no-preference"] as const) {
    test(`${look}: opening and closing the queue moves the focus, motion: ${reducedMotion}`, async ({
      page,
    }) => {
      test.skip(!sheet || isDesktop(page, look), "only where it is a sheet");
      await page.emulateMedia({ reducedMotion });
      await open(page, look);
      await send(page, playing(entry(1), [entry(1), entry(2)]));
      expect(await tabbed(page)).toEqual([
        "name",
        "progress",
        "search",
        "slab",
        "song",
        "transport",
        "volume",
      ]);

      await queueLink(page).focus();
      await page.keyboard.press("Enter");
      await expect(queueHeading(page)).toBeFocused();
      expect(await tabbed(page)).toEqual([
        "entry",
        "modes",
        "queue",
        "queue-tools",
        "song",
        "transport",
        "volume",
      ]);

      await closeQueue(page).focus();
      await page.keyboard.press("Enter");
      await expect(queueLink(page)).toBeFocused();
    });
  }

  test(`${look}: going to the queue's address moves the focus to it`, async ({
    page,
  }) => {
    test.skip(sheet, "a sheet has a test of its own");
    await open(page, look);
    await send(page, playing(entry(1), [entry(1), entry(2)]));
    // Nothing is hidden: the whole page is one, at every address.
    expect(await tabbed(page)).toEqual([
      "entry",
      "modes",
      "name",
      "progress",
      "queue",
      "queue-tools",
      "search",
      "song",
      "transport",
      "volume",
    ]);

    await visit(page, "#/queue");
    await expect(queueHeading(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(currentLink(page)).toBeFocused();
    for (const name of ["Shuffle", "Clear", "Repeat", "Single", "Consume"]) {
      await page.keyboard.press("Tab");
      await expect(page.getByRole("button", { name })).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(page.locator('[data-tlid="1"] [data-details]')).toBeFocused();
  });

  test(`${look}: a queue that is always open works at every address`, async ({
    page,
  }) => {
    test.skip(
      sheet && !isDesktop(page, look),
      "only where the queue is always shown",
    );
    await open(page, look);
    await send(page, playing(entry(1), [entry(1), entry(2)]));
    for (const hash of ["#/", "#/queue"]) {
      await page.evaluate((to) => {
        window.location.hash = to;
      }, hash);
      const row = page.locator('[data-tlid="2"] [data-details]');
      await row.focus();
      await expect(row, hash).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(row, hash).toBeFocused();
      await row.click();
      await expect(page.getByRole("dialog")).toContainText("Song 2");
      await page.getByRole("button", { name: "Close" }).last().click();
    }
  });

  test(`${look}: the back button closes the queue`, async ({ page }) => {
    test.skip(!sheet || isDesktop(page, look), "the queue is always shown");
    await open(page, look);
    await queueLink(page).click();
    await expect(queueHeading(page)).toBeVisible();

    await page.goBack();

    await expect(queueHeading(page)).toBeHidden();
    await expect(queueLink(page)).toBeVisible();
  });

  test(`${look}: closing the queue leaves no extra history`, async ({
    page,
  }) => {
    test.skip(!sheet || isDesktop(page, look), "the queue is always shown");
    await open(page, look);
    await queueLink(page).click();
    await closeQueue(page).click();
    await expect(queueHeading(page)).toBeHidden();

    await page.goBack();

    // Before the page: the queue does not open again.
    await expect(page).toHaveURL("about:blank");
  });

  test(`${look}: the queue can be opened by its address`, async ({ page }) => {
    test.skip(!sheet || isDesktop(page, look), "the queue is always shown");
    await open(page, look, "#/queue");
    await expect(queueHeading(page)).toBeVisible();

    await closeQueue(page).click();

    await expect(queueHeading(page)).toBeHidden();
    await expect(queueLink(page)).toBeVisible();
  });
}

// The page behind it keeps the colours of the look that crashed.
test("the page for a crashed look can be read", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("mopidy-coffee.template", "pour");
    // Pour draws with these.
    URL.createObjectURL = () => {
      throw new Error("no object URLs");
    };
  });
  await installPlayer(page);
  await page.goto("./");
  await expect(
    page.getByRole("heading", { name: "This look stopped working." }),
  ).toBeVisible();

  expect(await contrastProblems(page)).toEqual([]);
});

// The next song's details are read while it starts to play.
for (const look of Object.keys(looks) as TemplateId[]) {
  test(`${look}: closing the details keeps the user's place in the queue`, async ({
    page,
  }) => {
    const queue = Array.from({ length: 30 }, (_, i) => entry(i + 1));
    await open(page, look);
    await send(page, playing(queue[9]!, queue));
    if (!isDesktop(page, look)) await openQueue(page, look);
    const row = page.locator('[data-tlid="11"] [data-details]');
    await row.click();
    await send(page, playing(queue[10]!, queue));
    const scrolled = await queueScroll(page);

    await page.getByRole("button", { name: "Close" }).last().click();

    await expect(row).toBeFocused();
    expect(await queueScroll(page)).toBe(scrolled);
  });
}

// Needs both looks: the control that opened the dialog is replaced.
test("the dialog works with the keyboard", async ({ page }) => {
  await open(page, "pour");
  await send(page, playing(entry(1), [entry(1)]));
  await page.getByRole("button", { name: "Change look" }).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  const line = dialog.getByRole("button", { name: /^Line/ });
  for (let i = 0; i < 4; i++) {
    if (await line.evaluate((button) => button === document.activeElement)) {
      break;
    }
    await page.keyboard.press("Tab");
  }
  await expect(line).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(line).toHaveAttribute("aria-current", "true");

  await page.keyboard.press("Escape");

  await expect(dialog).toBeHidden();
  await expect(page.locator('.line [data-opens="templates"]')).toBeFocused();
});

test("line: the words of the modes have room beside them @edge", async ({
  page,
}) => {
  test.skip(page.viewportSize()!.width < 1200, "icons only, or one above");
  await open(page, "line", "#/queue");
  // Random mode is on, or its button would not be there.
  const options = { ...state().options, random: true };
  await send(page, playing(entry(1), undefined, { options }));

  const room = await page.evaluate(() =>
    [...document.querySelectorAll(".line-mode")].map((button) => {
      const outer = button.getBoundingClientRect();
      const parts = [...button.children].map((part) =>
        part.getBoundingClientRect(),
      );
      return Math.min(
        ...parts.map((part) => part.left - outer.left),
        ...parts.map((part) => outer.right - part.right),
      );
    }),
  );

  expect(room).toHaveLength(4);
  expect(Math.min(...room)).toBeGreaterThanOrEqual(8);
});

test("line: with no song, the sign's words start at the logo @edge", async ({
  page,
}) => {
  await open(page, "line");
  await send(page, playing(null));

  const words = (await page.getByText("Nothing is playing").boundingBox())!;
  const logo = (await page.locator(".line-name").boundingBox())!;

  expect(Math.abs(words.x - logo.x)).toBeLessThanOrEqual(2);
});

// A margin once moved each row's piece down and left gaps in the line.
test("line: every row's piece of the route fills its row", async ({ page }) => {
  await open(page, "line", "#/queue");
  const queue = Array.from({ length: 6 }, (_, i) =>
    entry(i + 1, { uri: `${i % 2 ? "local" : "spotify"}:${String(i)}` }),
  );
  await send(page, playing(queue[2]!, queue));

  const gaps = await page.evaluate(() =>
    [...document.querySelectorAll("[data-tlid]")].flatMap((row) => {
      const outer = row.getBoundingClientRect();
      const route = row.querySelector(".line-route")!.getBoundingClientRect();
      return Math.abs(route.top - outer.top) > 0.5 ||
        Math.abs(route.bottom - outer.bottom) > 0.5
        ? [row.getAttribute("data-tlid")]
        : [];
    }),
  );
  expect(gaps).toEqual([]);
});

// The wavy edge once lay outside the list, so the current song's band ended
// short of it and looked pushed in.
test("Pour's queue fills the whole column @edge", async ({ page }) => {
  test.skip(!isDesktop(page, "pour"), "a sheet, without an edge at its side");
  await open(page, "pour");
  const queue = Array.from({ length: 6 }, (_, i) => entry(i + 1));
  await send(page, playing(queue[2]!, queue));

  const { painted, rows, right } = await page.evaluate(() => {
    const column = document.querySelector(".pour-queue")!;
    const lefts = (elements: Iterable<Element>) =>
      [...elements]
        .map((element) => element.getBoundingClientRect())
        .filter(({ width }) => width > 0)
        .map(({ left }) => left);
    const current = column.querySelector('[data-state="current"]')!;
    return {
      painted: Math.min(
        ...lefts([column, ...column.querySelectorAll(".pour-edge")]),
      ),
      rows: lefts(column.querySelectorAll("[data-tlid]")),
      right: current.getBoundingClientRect().right,
    };
  });

  expect(new Set(rows)).toEqual(new Set([painted]));
  expect(right).toBe(page.viewportSize()!.width);
});
