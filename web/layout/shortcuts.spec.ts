/**
 * The keys of every look, in a real browser: where the focus really goes, what
 * the browser does with a key by itself, and what is in sight.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";

import type { TemplateId } from "../src/core/template.ts";
import { entry, snapshot, state } from "../src/test/messages.ts";
import {
  album,
  answered,
  complete,
  start,
  track,
} from "../src/test/search-lines.ts";
import { layoutProblems, tapProblems } from "./checks.ts";
import { push } from "./player.ts";
import {
  answer,
  drawn,
  field,
  list,
  openPage,
  openPopup,
  popup,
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

type Sent = { path: string; body: Record<string, unknown> }[];

/** A page with a playing song and a queue, and what it sends. */
async function open(
  page: Page,
  look: TemplateId,
  { songs = 5, current = 1, hash = "" } = {},
): Promise<Sent> {
  const sent: Sent = [];
  await openPage(page, look, hash);
  await page.route(/\/api\/(playback|mixer|queue|options)/, (route) => {
    const request = route.request();
    sent.push({
      path: new URL(request.url()).pathname.replace(/^.*\/api\//, ""),
      body: request.postDataJSON() as Record<string, unknown>,
    });
    return route.fulfill({ status: 204 });
  });
  await serve(page, songs, current);
  return sent;
}

async function serve(
  page: Page,
  songs: number,
  current = 1,
  gone?: number,
): Promise<void> {
  const queue = Array.from({ length: songs }, (_, i) => entry(i + 1));
  await push(
    page,
    snapshot({
      state: state({
        playback: {
          state: "playing",
          current: queue[current - 1]!,
          positionMs: 60_000,
          streamTitle: null,
        },
        queue: queue.filter(({ tlid }) => tlid !== gone),
      }),
    }),
  );
  await expect(page.locator(`[data-tlid="${String(songs)}"]`)).toBeAttached();
}

const paths = (sent: Sent) => sent.map(({ path }) => path);
const help = (page: Page) =>
  page.getByRole("dialog", { name: "Keyboard shortcuts" });
const row = (page: Page, tlid: number) =>
  page.locator(`[data-tlid="${String(tlid)}"]`);
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first();
const slider = (page: Page, name: string) =>
  page.getByRole("slider", { name }).first();

/** Open the queue by its link, and wait until the focus has moved there. */
async function openQueue(page: Page): Promise<void> {
  await page.locator('a[href="#/queue"]:visible').first().click();
  await expect(
    page.getByRole("heading", { name: "Queue", exact: true }),
  ).toBeFocused();
}

/** Press Tab until the control has the focus. */
async function tabTo(page: Page, control: Locator): Promise<void> {
  const focused = () =>
    control.evaluate((element) => element === document.activeElement);
  for (let i = 0; i < 100 && !(await focused()); i++) {
    await page.keyboard.press("Tab");
  }
  await expect(control).toBeFocused();
}

/** Press a key, and count what it alone sends. */
async function pressAlone(page: Page, sent: Sent, key: string) {
  sent.length = 0;
  await page.keyboard.press(key);
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  // A second request would come at once.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(resolve)),
  );
  return paths(sent);
}

/** Whether nothing covers the row, so that it can be seen whole. */
const uncovered = (element: Locator) =>
  element.evaluate((node) => {
    const { left, right, top, bottom } = node.getBoundingClientRect();
    return [top + 2, (top + bottom) / 2, bottom - 2].every((y) =>
      [left + 8, (left + right) / 2, right - 8].every((x) =>
        node.contains(document.elementFromPoint(x, y)),
      ),
    );
  });

const results = () => ({
  tracks: [track("local:1"), track("local:2"), track("local:3")],
  albums: [album("Absolution"), album("Origin")],
});

async function searched(page: Page, lines = results()): Promise<void> {
  await openPopup(page);
  await submit(page, "mua");
  await answer(page, start(["local"]), answered("local", lines), complete);
  await expect(popup(page).getByText("Title of local:1")).toBeAttached();
}

/** Open the help, and check its layout at both ends, with the signs on and off. */
async function helpFits(
  page: Page,
  look: TemplateId,
  hasTouch: boolean,
): Promise<void> {
  await open(page, look);
  await button(page, "Change look").click();
  await button(page, "Keyboard shortcuts").click();
  const sheet = help(page);
  await expect(sheet).toBeVisible();
  // The switch stands clear of the lists, also below two columns.
  const gap = await sheet.getByRole("switch").evaluate((element) => {
    const rows = element.parentElement!.querySelectorAll("dl > div");
    return (
      element.getBoundingClientRect().top -
      Math.max(...[...rows].map((row) => row.getBoundingClientRect().bottom))
    );
  });
  expect(gap).toBeGreaterThanOrEqual(15.5);

  for (const signs of ["on", "off"]) {
    for (const top of [0, 10_000]) {
      await sheet.evaluate((element, to) => {
        element.scrollTo({ top: to, behavior: "instant" });
      }, top);
      expect(await layoutProblems(page), `signs ${signs}`).toEqual([]);
      if (hasTouch) expect(await tapProblems(page)).toEqual([]);
    }
    await sheet.getByRole("switch").click();
  }
}

for (const look of looks) {
  test.describe(look, () => {
    test.describe("on a large screen", () => {
      onlyOn("desktop");

      test("Space presses a button that was reached with the keyboard", async ({
        page,
      }) => {
        const sent = await open(page, look);
        const mute = button(page, "Mute");
        await tabTo(page, mute);

        expect(await pressAlone(page, sent, "Space")).toEqual(["mixer/mute"]);
      });

      test.describe("Space pauses after a click with the mouse", () => {
        async function clickNext(page: Page): Promise<Sent> {
          const sent = await open(page, look);
          await button(page, "Next song").click();
          await expect.poll(() => paths(sent)).toEqual(["playback/next"]);
          return sent;
        }

        test("at once", async ({ page }) => {
          const sent = await clickNext(page);

          expect(await pressAlone(page, sent, "Space")).toEqual([
            "playback/pause",
          ]);
        });

        test("after the search was opened and closed", async ({ page }) => {
          const sent = await clickNext(page);
          await page.keyboard.press("/");
          await expect(popup(page)).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(popup(page)).toBeHidden();

          expect(await pressAlone(page, sent, "Space")).toEqual([
            "playback/pause",
          ]);
        });

        test("after the help was opened and closed", async ({ page }) => {
          const sent = await clickNext(page);
          await page.keyboard.press("?");
          await expect(help(page)).toBeVisible();
          await page.keyboard.press("?");
          await expect(help(page)).toBeHidden();

          expect(await pressAlone(page, sent, "Space")).toEqual([
            "playback/pause",
          ]);
        });

        /** Add a result with the keys alone, and close the search. */
        async function addAndClose(page: Page): Promise<void> {
          await expect(field(page)).toBeFocused();
          await submit(page, "mua");
          await answer(
            page,
            start(["local"]),
            answered("local", results()),
            complete,
          );
          await expect(
            popup(page).getByText("Title of local:1"),
          ).toBeAttached();
          await page.keyboard.press("ArrowDown");
          await page.keyboard.press("Enter");
          await page.keyboard.press("Escape");
          // Gone, not only hidden: the focus is given back then.
          await expect(page.locator(".search-popup")).toHaveCount(0);
        }

        test("after a result was added with the keys", async ({ page }) => {
          const sent = await clickNext(page);
          await page.keyboard.press("/");
          await addAndClose(page);

          expect(await pressAlone(page, sent, "Space")).toEqual([
            "playback/pause",
          ]);
        });

        test("on a removed entry, after a result was added", async ({
          page,
        }) => {
          const sent = await open(page, look);
          await button(page, "Remove Song 3").click();
          await expect.poll(() => paths(sent)).toEqual(["queue/remove"]);
          await serve(page, 5, 1, 3);
          await expect(row(page, 3)).toHaveCount(0);
          await page.keyboard.press("/");
          await addAndClose(page);

          expect(await pressAlone(page, sent, "Space")).toEqual([
            "playback/pause",
          ]);
        });

        test("on the search button, after a result was added", async ({
          page,
        }) => {
          const sent = await open(page, look);
          await openPopup(page);
          await addAndClose(page);

          expect(await pressAlone(page, sent, "Space")).toEqual([
            "playback/pause",
          ]);
          await expect(popup(page)).toBeHidden();
        });

        test("on an entry that has gone since", async ({ page }) => {
          const sent = await open(page, look);
          await button(page, "Remove Song 3").click();
          await expect.poll(() => paths(sent)).toEqual(["queue/remove"]);
          await serve(page, 5, 1, 3);
          await expect(row(page, 3)).toHaveCount(0);

          expect(await pressAlone(page, sent, "Space")).toEqual([
            "playback/pause",
          ]);
        });
      });

      test("a clicked button that is reached again with Tab takes Space", async ({
        page,
      }) => {
        const sent = await open(page, look);
        const next = button(page, "Next song");
        await next.click();
        await expect.poll(() => paths(sent)).toEqual(["playback/next"]);
        await page.keyboard.press("Tab");
        await page.keyboard.press("Shift+Tab");
        await expect(next).toBeFocused();
        // While it is pending, a second press is rightly ignored.
        await expect(next).not.toHaveAttribute("aria-busy");

        expect(await pressAlone(page, sent, "Space")).toEqual([
          "playback/next",
        ]);
      });

      test("A clicked slider gives its arrow keys away", async ({ page }) => {
        const sent = await open(page, look);
        const position = slider(page, "Song position");
        await position.click();
        await expect(position).toBeFocused();
        await expect.poll(() => paths(sent)).toEqual(["playback/seek"]);
        const clicked = sent[0]!.body["positionMs"] as number;

        await pressAlone(page, sent, "ArrowRight");
        expect(sent).toEqual([
          { path: "playback/seek", body: { positionMs: clicked + 5_000 } },
        ]);
        await page.keyboard.press("ArrowDown");

        await expect(row(page, 1)).toBeFocused();
      });

      test("A slider that was reached with Tab keeps its arrow keys", async ({
        page,
      }) => {
        await open(page, look);
        const volume = slider(page, "Volume");
        await tabTo(page, volume);

        await page.keyboard.press("ArrowRight");

        await expect(volume).toHaveValue("51");
      });

      test("Down leaves the field for the results", async ({ page }) => {
        // Low enough that a few results are more than the list shows.
        await page.setViewportSize({ width: 1280, height: 420 });
        await open(page, look);
        await searched(page);
        await list(page).evaluate((element) => {
          element.scrollTo({ top: 150, behavior: "instant" });
        });
        // The position is remembered when the scroll is announced.
        await drawn(page);
        await page.keyboard.press("Escape");
        await expect(popup(page)).toBeHidden();
        await openPopup(page);
        await expect(field(page)).toBeFocused();

        await page.keyboard.press("ArrowDown");

        // The first result that can be seen, not the first of all.
        const focused = popup(page).locator("[data-pick]:focus");
        await expect(focused).toBeInViewport({ ratio: 0.99 });
        const [top, listTop, above] = await focused.evaluate((node) => {
          const results = node.closest(".search-list")!;
          const rows = [...results.querySelectorAll("[data-pick]")];
          return [
            node.getBoundingClientRect().top,
            results.getBoundingClientRect().top,
            rows[rows.indexOf(node) - 1]!.getBoundingClientRect().top,
          ];
        });
        expect(top).toBeGreaterThanOrEqual(listTop);
        expect(above).toBeLessThan(listTop);
        await page.keyboard.press("/");
        await expect(field(page)).toBeFocused();
        expect(
          await field(page).evaluate((input: HTMLInputElement) =>
            input.value.slice(input.selectionStart!, input.selectionEnd!),
          ),
        ).toBe("mua");
      });

      test("Going back returns to the chosen result", async ({ page }) => {
        await open(page, look);
        await searched(page);
        const rows = popup(page).locator("[data-pick]");
        for (let step = 1; step <= 4; step++) {
          await page.keyboard.press("ArrowDown");
        }
        await expect(rows.nth(3)).toBeFocused();
        await expect(rows.nth(3)).toContainText("Absolution");

        await page.keyboard.press("Enter");
        await answer(
          page,
          start(["local"]),
          answered("local", { tracks: [track("local:9")] }),
          complete,
        );
        await expect(popup(page).getByText("Title of local:9")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(rows.nth(3)).toBeFocused();
        await page.keyboard.press("ArrowDown");

        await expect(rows.nth(4)).toBeFocused();
      });

      test("Going back returns to an album that was clicked", async ({
        page,
      }) => {
        // Low enough that the albums are more than the list shows.
        await page.setViewportSize({ width: 1280, height: 488 });
        await open(page, look);
        const albums = Array.from({ length: 8 }, (_, i) =>
          album(`Album ${String(i + 1)}`),
        );
        await searched(page, { tracks: [track("local:1")], albums });
        // A row that was reached before, which must not come back.
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("4");
        const rows = popup(page).locator("[data-pick]");
        await expect(rows).toHaveCount(10);
        await list(page).evaluate((element) => {
          element.scrollTo({ top: element.scrollHeight, behavior: "instant" });
        });
        await drawn(page);

        // The seventh album is partly hidden now, with rows below the albums.
        await rows.nth(7).getByRole("button").click();
        await answer(
          page,
          start(["local"]),
          answered("local", { tracks: [track("local:9")] }),
          complete,
        );
        await expect(popup(page).getByText("Title of local:9")).toBeVisible();
        await page.keyboard.press("Escape");

        await expect(rows.nth(7)).toBeFocused();
        await expect(rows.nth(7)).toBeInViewport({ ratio: 0.99 });
      });

      test("A held key goes on for volume and seeking only", async ({
        page,
      }) => {
        const sent = await open(page, look);
        /** A key held for a second, as a system that repeats 30 times does. */
        const hold = (key: string) =>
          page.evaluate(async (held) => {
            const volume = document.querySelector<HTMLInputElement>(
              'input[aria-label="Volume"]',
            )!;
            const steps: number[] = [];
            let last = volume.value;
            for (let i = 0; i < 30; i++) {
              const event = new KeyboardEvent("keydown", {
                key: held,
                repeat: i > 0,
                bubbles: true,
                cancelable: true,
              });
              document.body.dispatchEvent(event);
              await new Promise((resolve) => setTimeout(resolve, 33));
              if (volume.value !== last) steps.push(event.timeStamp);
              last = volume.value;
            }
            return steps;
          }, key);

        const steps = await hold("+");
        const gaps = steps.slice(1).map((at, i) => at - steps[i]!);
        expect(steps.length).toBeGreaterThan(3);
        expect(Math.min(...gaps)).toBeGreaterThanOrEqual(100);

        // An arrow key too: several seeks, each further on.
        sent.length = 0;
        await hold("ArrowRight");
        const seeks = () =>
          sent.flatMap(({ path, body }) =>
            path === "playback/seek" ? [body["positionMs"] as number] : [],
          );
        await expect.poll(() => seeks().at(-1)).toBeGreaterThan(80_000);
        expect(seeks().length).toBeGreaterThan(3);

        sent.length = 0;
        await hold(" ");
        expect(paths(sent).filter((path) => path !== "mixer/volume")).toEqual([
          "playback/pause",
        ]);
      });
    });

    test.describe("in the queue", () => {
      // Line shows its queue on every screen, Pour only on a large one.
      test.skip(
        () => look === "pour" && test.info().project.name !== "desktop",
        "Pour hides its queue here",
      );

      test("Down enters the queue at the current song", async ({ page }) => {
        await open(page, look, { songs: 30, current: 20 });

        for (const tlid of [20, 21]) {
          await page.keyboard.press("ArrowDown");
          const current = row(page, tlid);
          await expect(current).toBeFocused();
          await expect(current).toBeInViewport({ ratio: 0.99 });
          expect(await uncovered(current)).toBe(true);
          // Pour's desktop has the ring on the card, clear of the wavy edge.
          const rings = await current.evaluate((element) =>
            [element, element.querySelector("[data-card]")].map(
              (part) => part && getComputedStyle(part).outlineStyle,
            ),
          );
          expect(rings).toContain("solid");
        }
      });
    });

    test.describe("in a small window", () => {
      onlyOn("phone");

      test("Esc closes one thing at a time", async ({ page }) => {
        await open(page, look);
        await openQueue(page);
        await page.keyboard.press("/");
        await expect(popup(page)).toBeVisible();
        // Out of the field, where "?" would be typed.
        await field(page).press("Tab");
        await page.keyboard.press("?");
        await expect(help(page)).toBeVisible();

        await page.keyboard.press("Escape");
        // Not only hidden: the browser announces the closing a frame later.
        await expect(
          page.locator('dialog[aria-labelledby="dialog-title"]'),
        ).toHaveCount(0);
        await expect(popup(page)).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(popup(page)).toBeHidden();
        expect(new URL(page.url()).hash).toBe("#/queue");
        await page.keyboard.press("Escape");

        await expect.poll(() => new URL(page.url()).hash).toBe("");
      });

      test("Esc beside the search closes only the search", async ({ page }) => {
        await open(page, look);
        await openQueue(page);
        await page.keyboard.press("/");
        await expect(popup(page)).toBeVisible();
        await page.evaluate(() => {
          (document.activeElement as HTMLElement).blur();
        });

        await page.keyboard.press("Escape");

        await expect(page.locator(".search-popup")).toHaveCount(0);
        expect(new URL(page.url()).hash).toBe("#/queue");
      });

      test("Quick Escapes do not leave the page", async ({ page }) => {
        await open(page, look);
        await openQueue(page);

        // Separate presses are too slow to show the fault.
        await page.evaluate(() => {
          for (let i = 0; i < 3; i++) {
            document.activeElement!.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "Escape",
                bubbles: true,
                cancelable: true,
              }),
            );
          }
        });

        await expect.poll(() => new URL(page.url()).hash).toBe("");
        // Going back takes a moment, so give it one before looking.
        await page.evaluate(
          () => new Promise((resolve) => setTimeout(resolve, 300)),
        );
        expect(page.url()).not.toBe("about:blank");
        await expect(page.locator('[data-slot="song"]')).toBeAttached();
      });
    });

    test("A queue that is not shown is not entered", async ({ page }) => {
      test.skip(
        look !== "pour" || test.info().project.name !== "phone",
        "only Pour hides its queue, in a small window",
      );
      const sent = await open(page, look, { songs: 30, current: 20 });

      await page.keyboard.press("ArrowDown");
      expect(await page.evaluate(() => document.activeElement?.tagName)).toBe(
        "BODY",
      );

      // Nor does it take a clicked button for a chosen one.
      await button(page, "Next song").click();
      await page.keyboard.press("ArrowDown");
      expect(await pressAlone(page, sent, "Space")).toEqual(["playback/pause"]);

      await openQueue(page);
      await page.keyboard.press("ArrowDown");
      await expect(row(page, 20)).toBeFocused();
    });

    test("a result whose button is hidden is answered in words", async ({
      page,
    }) => {
      test.skip(test.info().project.name !== "phone", "the same at every size");
      await open(page, look);
      await searched(page);
      await page.keyboard.press("ArrowDown");

      await page.keyboard.press("Shift+Enter");

      await expect(
        popup(page).getByText("Play next: Title of local:1", { exact: true }),
      ).toBeVisible();
    });

    test("The help fits every screen @edge", async ({ page, hasTouch }) => {
      await helpFits(page, look, hasTouch);
    });

    test.describe("on an iPhone", () => {
      test.use({
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
      });

      // "Option" is wider than "Alt".
      test("The help fits with the Mac's names of the keys @edge", async ({
        page,
        hasTouch,
      }) => {
        await helpFits(page, look, hasTouch);
        await expect(help(page).getByText("Option").first()).toBeAttached();
      });
    });
  });
}
