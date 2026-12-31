/**
 * Dragging a queue entry, in a real browser: it needs a layout, a finger and
 * animation frames. design.md of add-queue, section 5.
 */
import { type CDPSession, expect, type Page, test } from "@playwright/test";

import type { State } from "../src/api/messages";
import type { TemplateId } from "../src/core/template.ts";
import { entry, snapshot, state } from "../src/test/messages.ts";
import { installPlayer, push, showAll } from "./player.ts";

const looks: TemplateId[] = ["pour", "line"];

const songs = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    entry(i + 1, { title: `Track ${String(i + 1)}` }),
  );

function playing(queue: State["queue"], current = queue[1]!) {
  return snapshot({
    state: state({
      playback: {
        state: "playing",
        current,
        positionMs: 0,
        streamTitle: null,
      },
      queue,
    }),
  });
}

type Command = { body: unknown; answer: () => Promise<void> };

/** Open the queue and answer its commands only when the test says so. */
async function open(
  page: Page,
  look: TemplateId,
  queue: State["queue"],
): Promise<Command[]> {
  await page.addInitScript((id) => {
    localStorage.setItem("mopidy-coffee.template", id);
  }, look);
  await installPlayer(page);
  const commands: Command[] = [];
  await page.route("**/api/queue/*", (route) => {
    commands.push({
      body: route.request().postDataJSON(),
      answer: () => route.fulfill({ status: 204 }),
    });
  });
  await page.goto("./#/queue");
  await push(page, playing(queue));
  // The sheet and the drawings have arrived.
  await expect(page.locator('[data-tlid="3"]')).toBeInViewport();
  await page.evaluate(() => document.fonts.ready);
  return commands;
}

const row = (page: Page, tlid: number) =>
  page.locator(`[data-tlid="${String(tlid)}"]`);
const grip = (page: Page, tlid: number) =>
  page.getByRole("button", {
    name: `Move Track ${String(tlid)}`,
    exact: true,
  });

const shown = (page: Page, count = 6) =>
  page
    .locator("[data-tlid]")
    .evaluateAll(
      (rows, count) =>
        rows.slice(0, count).map((each) => Number(each.dataset.tlid)),
      count,
    );

async function centre(selector: ReturnType<typeof row>) {
  const box = (await selector.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

type Point = { x: number; y: number };

/** A finger, as the browser gets it from the screen. */
async function finger(page: Page) {
  const session: CDPSession = await page.context().newCDPSession(page);
  const touch = (type: string, points: Point[]) =>
    session.send("Input.dispatchTouchEvent", {
      type: type as "touchStart",
      touchPoints: points,
    });
  return {
    down: (at: Point) => touch("touchStart", [at]),
    /** In small steps, as a finger moves. */
    async move(from: Point, to: Point) {
      for (let step = 1; step <= 10; step++) {
        await touch("touchMove", [
          {
            x: from.x + ((to.x - from.x) * step) / 10,
            y: from.y + ((to.y - from.y) * step) / 10,
          },
        ]);
      }
    },
    up: () => touch("touchEnd", []),
  };
}

/** Frames in which the drag has seen where the pointer is. */
const frames = (page: Page) =>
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

/** A point below the middle of an entry, or above it going up. */
async function over(page: Page, tlid: number, share = 0.6): Promise<Point> {
  const box = (await row(page, tlid).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height * share };
}

for (const look of looks) {
  test(`${look}: a drag moves a song and sends one command`, async ({ page }, {
    project,
  }) => {
    test.skip(!["phone", "desktop"].includes(project.name));
    // Line runs its queue in a grid there, which has its own check.
    test.skip(look === "line" && project.name === "desktop");
    // High enough to see the fifth song, so that nothing scrolls.
    if (project.name === "phone") {
      await page.setViewportSize({ width: 360, height: 1000 });
    }
    const commands = await open(page, look, songs(30));
    const from = await centre(grip(page, 3));
    const to = await over(page, 5, 0.8);
    const hand = project.name === "desktop" ? null : await finger(page);

    if (!hand) {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x, to.y, { steps: 10 });
    } else {
      await hand.down(from);
      await hand.move(from, { x: from.x, y: to.y });
    }
    await frames(page);

    // The order changes while dragging, and nothing is sent yet.
    await expect.poll(() => shown(page)).toEqual([1, 2, 4, 5, 3, 6]);
    expect(commands).toEqual([]);
    await expect(row(page, 3)).toHaveAttribute("data-lifted", "");
    await page.screenshot({
      path: `layout-screenshots/${look}-${project.name}-dragging.png`,
    });

    if (!hand) await page.mouse.up();
    else await hand.up();

    await expect.poll(() => commands.length).toBe(1);
    expect(commands[0]!.body).toEqual({ tlid: 3, after: 5 });
    await expect(row(page, 3)).not.toHaveAttribute("data-lifted");
    // Not back before the answer.
    await frames(page);
    expect(await shown(page)).toEqual([1, 2, 4, 5, 3, 6]);
    // The press that ended the drag opened nothing.
    await expect(
      page.getByRole("button", { name: /^Done moving/ }),
    ).toHaveCount(0);
  });

  test(`${look}: scrolling does not move a song`, async ({ page }, {
    project,
  }) => {
    test.skip(project.name !== "phone");
    const commands = await open(page, look, songs(30));
    for (const part of ["[data-details]", '[aria-label^="Play "]']) {
      const start = await centre(row(page, 5).locator(part));
      const before = (await row(page, 5).boundingBox())!.y;
      const hand = await finger(page);

      await hand.down(start);
      await hand.move(start, { x: start.x, y: start.y - 120 });
      await hand.up();

      await expect
        .poll(async () => (await row(page, 5).boundingBox())!.y)
        .toBeLessThan(before - 40);
    }
    expect(commands).toEqual([]);
    expect(await shown(page)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  test(`${look}: a song is dragged before the current one in random mode`, async ({
    page,
  }) => {
    const queue = songs(40);
    const commands = await open(page, look, queue);
    const message = playing(queue, queue[14]);
    message.state!.options.random = true;
    await push(page, message);
    // The shown part begins with the current song.
    await expect(row(page, 14)).toHaveCount(0);
    await row(page, 15).scrollIntoViewIfNeeded();
    const from = await centre(grip(page, 16));
    const to = await over(page, 15, 0.3);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });

    await expect.poll(async () => (await shown(page))[0]).toBe(16);
    await page.mouse.up();

    await expect.poll(() => commands.length).toBe(1);
    expect(commands[0]!.body).toEqual({ tlid: 16, after: 14 });
    await expect(row(page, 16)).toBeAttached();
    // Nothing runs on once the song was let go.
    const looks = await page.evaluate(async () => {
      let count = 0;
      const original = document.elementsFromPoint.bind(document);
      document.elementsFromPoint = (x, y) => {
        count += 1;
        return original(x, y);
      };
      for (let frame = 0; frame < 5; frame++) {
        await new Promise(requestAnimationFrame);
      }
      return count;
    });
    expect(looks).toBe(0);
  });

  test(`${look}: a drag near the edge scrolls the queue`, async ({ page }, {
    project,
  }) => {
    test.skip(project.name !== "phone");
    test.slow();
    const commands = await open(page, look, songs(1000));
    await showAll(page);
    const from = await centre(grip(page, 3));
    const hand = await finger(page);
    await hand.down(from);
    // Down to what covers the lower part of the screen.
    const edge = await page.evaluate(() => {
      const list = document
        .querySelector("[data-tlid]")!
        .closest("ol")!.parentElement!;
      const covered = parseFloat(
        getComputedStyle(document.documentElement).scrollPaddingBottom,
      );
      return getComputedStyle(list).overflowY === "auto"
        ? list.getBoundingClientRect().bottom
        : window.innerHeight - (covered || 0);
    });

    await hand.move(from, { x: from.x, y: edge - 4 });

    // Held there, the queue scrolls on.
    const place = () =>
      page
        .locator("[data-tlid]")
        .evaluateAll((rows) =>
          rows.findIndex((each) => each.dataset.tlid === "3"),
        );
    await expect.poll(place, { timeout: 10_000 }).toBeGreaterThan(15);
    await hand.up();
    await expect.poll(() => commands.length).toBe(1);
    const landed = await place();
    // Behind the entry that now stands before it.
    expect(commands[0]!.body).toEqual({ tlid: 3, after: landed + 1 });
    await expect(row(page, 3)).toBeInViewport();
  });

  test(`${look}: others change the queue during a drag`, async ({ page }, {
    project,
  }) => {
    test.skip(project.name !== "phone");
    const queue = songs(8);
    const commands = await open(page, look, queue);
    const from = await centre(grip(page, 4));
    const hand = await finger(page);
    await hand.down(from);
    const down = { x: from.x, y: from.y + 30 };
    await hand.move(from, down);
    await frames(page);

    // Another song is removed, and the next one starts.
    const fewer = queue.filter(({ tlid }) => tlid !== 6);
    await push(page, playing(fewer, fewer[2]));
    await frames(page);
    await expect(row(page, 4)).toHaveAttribute("data-lifted", "");

    // The dragged song itself is removed: the drag ends.
    await push(
      page,
      playing(
        fewer.filter(({ tlid }) => tlid !== 4),
        fewer[2],
      ),
    );
    await expect(row(page, 4)).toHaveCount(0);
    await hand.move(down, { x: from.x, y: from.y + 90 });
    await hand.up();
    await frames(page);
    expect(commands).toEqual([]);
    await expect(page.locator("[data-lifted]")).toHaveCount(0);

    // And the next drag works.
    const again = await centre(grip(page, 5));
    await hand.down(again);
    const to = await over(page, 7, 0.8);
    await hand.move(again, { x: again.x, y: to.y });
    await frames(page);
    await hand.up();
    await expect.poll(() => commands.length).toBe(1);
  });
}

test("line: a drag goes where the pointer is in a grid", async ({ page }, {
  project,
}) => {
  test.skip(project.name !== "desktop");
  const commands = await open(page, "line", songs(30));
  const drag = async (tlid: number, to: () => Promise<Point>) => {
    const from = await centre(grip(page, tlid));
    const card = await centre(row(page, tlid));
    const target = await to();
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(
      from.x + target.x - card.x,
      from.y + target.y - card.y,
      { steps: 15 },
    );
    await frames(page);
    await page.mouse.up();
  };
  const columns = await page.locator("[data-tlid]").evaluateAll((rows) => {
    const [first] = rows;
    const top = first!.getBoundingClientRect().top;
    return rows.filter((each) => each.getBoundingClientRect().top === top)
      .length;
  });
  expect(columns).toBeGreaterThanOrEqual(4);

  // Two places to the right.
  await drag(3, () => centre(row(page, 5)));
  await expect.poll(() => commands.length).toBe(1);
  expect(commands[0]!.body).toEqual({ tlid: 3, after: 5 });
  await commands[0]!.answer();

  // The row below, in the same column.
  const below = () =>
    page
      .locator("[data-tlid]")
      .nth(2 + columns)
      .getAttribute("data-tlid")
      .then(Number);
  const target = await below();
  await drag(4, () => centre(row(page, target)));
  await expect.poll(() => commands.length).toBe(2);
  const landed = (await shown(page, 30)).indexOf(4);
  expect(landed).toBe(2 + columns);
  await page.screenshot({
    path: "layout-screenshots/line-desktop-after-drag.png",
  });
});

test("line: the dragged card lies over the route", async ({ page }, {
  project,
}) => {
  test.skip(project.name !== "desktop", "elsewhere the route is beside it");
  await open(page, "line", songs(30));
  const from = await centre(grip(page, 8));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  // Up to where the card crosses a station.
  await page.mouse.move(from.x, from.y - 80, { steps: 10 });
  await frames(page);
  // The route takes no pointer, so it has to for the hit test.
  await page.addStyleTag({
    content: ".line-station { pointer-events: auto !important }",
  });

  const stations = await page.evaluate(() => {
    const card = document.querySelector("[data-lifted] [data-card]")!;
    const own = card.getBoundingClientRect();
    return [...document.querySelectorAll(".line-station")].flatMap(
      (station) => {
        const box = station.getBoundingClientRect();
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        const under =
          x > own.left && x < own.right && y > own.top && y < own.bottom;
        return under ? [card.contains(document.elementFromPoint(x, y))] : [];
      },
    );
  });
  expect(stations.length).toBeGreaterThan(0);
  expect(stations).not.toContain(false);
  await page.mouse.up();
});

// A phone, the least room (a small phone on its side) and a desktop.
const rooms = [
  ["phone", null],
  ["phone", { width: 568, height: 320 }],
  ["desktop", null],
] as const;

for (const [look, [screen, size]] of looks.flatMap((look) =>
  rooms.map((room) => [look, room] as const),
)) {
  const where = size ? "a low screen" : screen;
  test(`${look}: the dragged card stays in sight, ${where}`, async ({ page }, {
    project,
  }) => {
    test.skip(project.name !== screen);
    const touch = screen === "phone";
    if (size) await page.setViewportSize(size);
    await open(page, look, songs(30));
    await grip(page, 8).evaluate((button) => {
      button.scrollIntoView({ block: "center" });
    });
    const from = await centre(grip(page, 8));
    const { width, height } = page.viewportSize()!;
    const hand = touch ? await finger(page) : null;
    if (hand) await hand.down(from);
    else {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
    }

    let at = from;
    for (const to of [
      { x: from.x, y: height - 1 },
      { x: width - 1, y: 1 },
    ]) {
      if (hand) await hand.move(at, to);
      else await page.mouse.move(to.x, to.y, { steps: 10 });
      at = to;
      // Until the edge has scrolled the list to its end.
      await page.evaluate(() => {
        Object.assign(window, { listTop: undefined });
      });
      await page.waitForFunction(
        () => {
          const list = document.querySelector("[data-tlid]")!.closest("ol")!;
          const { top } = list.getBoundingClientRect();
          const seen = window as { listTop?: number };
          const still = seen.listTop === top;
          seen.listTop = top;
          return still;
        },
        undefined,
        { polling: 150 },
      );

      // Its upper and its lower edge are drawn, and nothing lies on them.
      await expect
        .poll(() =>
          row(page, 8)
            .locator("[data-card]")
            .evaluate((card) => {
              const box = card.getBoundingClientRect();
              const x = box.left + box.width / 2;
              const list = card.closest("ol")!.getBoundingClientRect();
              // What the page keeps free for Line's dock.
              const covered = parseFloat(
                getComputedStyle(document.documentElement).scrollPaddingBottom,
              );
              const room =
                window.innerHeight - (covered || 0) - Math.max(list.top, 0);
              return [
                ...[box.top + 4, box.bottom - 4].map((y) =>
                  card.contains(document.elementFromPoint(x, y)),
                ),
                // Where less of the list shows than the card is high, it
                // lies over what is above the list instead.
                box.top >= list.top - 1 || room < box.height,
              ];
            }),
        )
        .toEqual([true, true, true]);
    }
    if (hand) await hand.up();
    else await page.mouse.up();
  });
}
