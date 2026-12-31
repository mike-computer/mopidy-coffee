import { expect, type Page } from "@playwright/test";

import { queue, startPaused } from "./mopidy.ts";
import {
  button,
  open,
  openQueue,
  play,
  playing,
  queued,
  queueRegion,
  test,
} from "./page.ts";

const A = /Tone A/;
const C = /Tone C sharp/;
const E = /Tone E/;

test("The queue is changed and restored, and every device follows", async ({
  page,
  another,
  press,
  isMobile,
}) => {
  await queue();
  // With a current song that stays where it is.
  await startPaused();
  await open(page);
  const other = await another("Line");
  await expect(play(page)).toBeVisible();
  await openQueue(page);
  const inOrder = async (...titles: RegExp[]) => {
    for (const open of [page, other]) {
      await expect(queued(open)).toHaveText(titles);
    }
  };
  await inOrder(A, C, E);

  await press(button(page, "Move Tone E"));
  await press(button(page, "Move Tone E earlier"));
  await press(button(page, "Done moving Tone E"));
  await inOrder(A, E, C);

  // And with the keys, on the other device.
  if (!isMobile) await moveWithKeys(other, inOrder);

  await press(button(page, "Remove Tone E"));
  await inOrder(A, C);
  await press(button(page, "Undo"));
  await inOrder(A, E, C);

  // The current song is kept.
  await press(button(queueRegion(page), "Clear"));
  await inOrder(A);
  await press(button(page, "Undo"));
  await inOrder(A, E, C);
});

test("The songs that a chosen one passes still wait", async ({
  page,
  another,
  press,
}) => {
  await queue();
  await startPaused();
  await open(page);
  const other = await another("Line");
  await openQueue(page);

  await press(button(page, "Play Tone E"));

  for (const open of [page, other]) {
    await expect(queued(open)).toHaveText([A, E, C]);
    await expect(playing(open, "Tone E")).toBeVisible();
    await expect(button(open, "Play Tone C sharp")).toBeVisible();
  }
});

test("A played song is added again on its own", async ({
  page,
  another,
  press,
}) => {
  await queue();
  await startPaused();
  await open(page);
  const other = await another("Line");
  await openQueue(page);
  await press(button(page, "Play Tone C sharp"));

  await press(button(page, "Add to queue again: Tone A"));
  for (const open of [page, other]) {
    await expect(queued(open)).toHaveText([A, C, E, A]);
    await expect(playing(open, "Tone C sharp")).toBeVisible();
  }

  await press(button(page, "Undo"));
  for (const open of [page, other]) {
    await expect(queued(open)).toHaveText([A, C, E]);
  }
});

test("Only the played songs are cleared, and come back", async ({
  page,
  another,
  press,
}) => {
  await queue();
  await startPaused();
  await open(page);
  const other = await another("Line");
  await openQueue(page);
  await press(button(page, "Play Tone C sharp"));
  await expect(button(page, "Add to queue again: Tone A")).toBeVisible();

  await press(button(page, "Clear played"));
  for (const open of [page, other]) {
    await expect(queued(open)).toHaveText([C, E]);
    await expect(button(open, "Clear played")).toHaveCount(0);
  }

  await press(button(page, "Undo"));
  for (const open of [page, other]) {
    await expect(queued(open)).toHaveText([A, C, E]);
  }
});

/** There and back, so that the order stays as it was. */
async function moveWithKeys(
  page: Page,
  inOrder: (...titles: RegExp[]) => Promise<void>,
) {
  // Down picks the current song first, then the two after it.
  for (let step = 0; step < 3; step++) await page.keyboard.press("ArrowDown");
  await expect(queued(page).filter({ hasText: C })).toBeFocused();
  await page.keyboard.press("Alt+ArrowUp");
  await inOrder(A, C, E);
  await page.keyboard.press("Alt+ArrowDown");
  await inOrder(A, E, C);
}
