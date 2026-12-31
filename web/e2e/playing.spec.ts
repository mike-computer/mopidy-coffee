import { expect } from "@playwright/test";

import { mopidy, queue, TONES } from "./mopidy.ts";
import {
  along,
  button,
  closeSearch,
  open,
  pause,
  play,
  playing,
  popup,
  position,
  search,
  test,
  volume,
} from "./page.ts";

test("A song is found and played, and every device follows", async ({
  page,
  another,
  press,
}) => {
  await open(page);
  const other = await another("Line");
  const both = [page, other];

  await search(page, "tone");
  await press(button(popup(page), "Add to queue: Tone A"));
  await press(button(popup(page), "Add to queue: Tone C sharp"));
  await expect(popup(page).getByText("In queue")).toHaveCount(2);
  await closeSearch(page);

  await press(play(page));
  for (const open of both) {
    await expect(playing(open, "Tone A")).toBeVisible();
    await expect(pause(open)).toBeVisible();
    // The time passes, so the audio really runs.
    await expect(position(open)).not.toHaveValue("0");
  }

  await press(pause(page));
  for (const open of both) await expect(play(open)).toBeVisible();

  // A tone lasts 19 seconds.
  await press(position(page), await along(position(page), 0.75));
  for (const open of both) {
    await expect(position(open)).toHaveValue(/^1[2-6]$/);
  }

  await press(volume(page), await along(volume(page), 0.2));
  await expect(volume(page)).not.toHaveValue("50");
  const level = await volume(page).inputValue();
  expect(Number(level)).toBeLessThan(35);
  await expect(volume(other)).toHaveValue(level);
  await expect.poll(() => mopidy("core.mixer.get_volume")).toBe(Number(level));

  await press(button(page, "Mute"));
  await expect(button(other, "Mute")).toHaveAttribute("aria-pressed", "true");

  await press(button(page, "Next song"));
  // Next plays the song it goes to.
  for (const open of both) {
    await expect(playing(open, "Tone C sharp")).toBeVisible();
    await expect(pause(open)).toBeVisible();
  }

  await press(pause(other));
  await expect(play(page)).toBeVisible();
  await expect.poll(() => mopidy("core.playback.get_state")).toBe("paused");
});

test("A song added to a finished queue is the one that plays", async ({
  page,
  another,
  press,
}) => {
  await queue(TONES.slice(0, 2));
  await open(page);
  const other = await another("Line");
  await press(play(page));
  await expect(playing(page, "Tone A")).toBeVisible();
  await press(button(page, "Next song"));
  await expect(playing(page, "Tone C sharp")).toBeVisible();
  // To its end, as when nobody touches the page.
  await press(position(page), await along(position(page), 0.8));
  for (const open of [page, other]) {
    await expect(open.getByText("Nothing is playing")).toBeVisible({
      timeout: 15_000,
    });
  }

  await search(page, "tone");
  await press(button(popup(page), "Add to queue: Tone E"));
  await expect(popup(page).getByText("In queue")).toHaveCount(1);
  await closeSearch(page);
  // The other device was opened later, or by somebody else.
  await other.reload();
  await expect(other.getByText("1 to come")).toBeVisible();

  await press(play(page));

  for (const open of [page, other]) {
    await expect(playing(open, "Tone E")).toBeVisible();
  }
});
