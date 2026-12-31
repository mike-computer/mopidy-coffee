/**
 * The reason why this project exists: a source that takes its time delays
 * nobody and nothing but its own results.
 */
import { expect, type Page } from "@playwright/test";

import { mopidy, queue, TONES } from "./mopidy.ts";
import {
  along,
  button,
  open,
  pause,
  play,
  popup,
  search,
  test,
  volume,
} from "./page.ts";

/** A control must have reacted on another device by then. */
const AT_ONCE = { timeout: 1_000 };
/** The quick sources must have shown their songs; the slow one takes 5 s. */
const SOON = { timeout: 2_500 };

/** The slow source in the list of sources, which says how far it is. */
const slow = (page: Page, state: string) =>
  popup(page)
    .getByRole("combobox", { name: "Show results from" })
    .locator("option", { hasText: `Slow source: ${state}` });
const toneA = (page: Page) => button(popup(page), "Add to queue: Tone A");

test("A slow source holds up neither controls nor other searches", async ({
  page,
  another,
  press,
}) => {
  await queue(TONES.slice(0, 2));
  await mopidy("core.playback.play");
  await open(page);
  const other = await another("Line");
  const searchers = [await another(), await another("Line"), await another()];
  await expect(pause(page)).toBeVisible();

  // Three people search for different things. The slow source can only take
  // one after the other, so the last one waits for three of its turns.
  for (const [index, text] of ["tone", "tone a", "test tones"].entries()) {
    const searcher = searchers[index]!;
    await search(searcher, text);
    await expect(toneA(searcher), text).toBeVisible(SOON);
    await expect(slow(searcher, "searching"), text).toBeAttached();
  }
  const [first, second, last] = searchers as [Page, Page, Page];

  await press(pause(page));
  await expect(play(other)).toBeVisible(AT_ONCE);
  await press(play(page));
  await expect(pause(other)).toBeVisible(AT_ONCE);
  await press(volume(page), await along(volume(page), 0.8));
  await expect(volume(other)).not.toHaveValue("50", AT_ONCE);
  // A search result can be added while its search still runs.
  await press(button(popup(first), "Add to queue: Tone E"));
  await expect(
    other.getByRole("button", { name: "Remove Tone E" }),
  ).toBeVisible(AT_ONCE);

  await press(button(popup(first), "Stop"));
  await expect(slow(first, "stopped")).toBeAttached(AT_ONCE);
  await expect(toneA(first)).toBeVisible();

  // Someone opens the slow source's folders meanwhile.
  await press(button(popup(second), "Clear search"));
  await press(button(popup(second), "Browse folders"));
  await press(button(popup(second), "Slow source"));
  await expect(button(popup(second), "Stop")).toBeVisible();
  await press(button(page, "Next song"));
  await expect(
    other.getByRole("heading", { level: 2, name: "Tone C sharp" }),
  ).toBeVisible(AT_ONCE);
  // All of this has happened while the slow source was still at work.
  await expect(slow(last, "searching")).toBeAttached();

  // Its answers arrive in the end, but not where the search was stopped.
  await expect(slow(last, "nothing")).toBeAttached({ timeout: 25_000 });
  await expect(slow(first, "stopped")).toBeAttached();
});
