import { expect } from "@playwright/test";

import { elsewhereUrl } from "../dev-mopidy.ts";
import {
  mopidy,
  queue,
  reset,
  startMopidy,
  stopMopidy,
  TONES,
} from "./mopidy.ts";
import {
  along,
  button,
  open,
  openQueue,
  pause,
  play,
  playing,
  position,
  queued,
  test,
  volume,
} from "./page.ts";

test.afterEach(() => startMopidy());

test("The page comes back by itself after a restart of Mopidy", async ({
  page,
  another,
  press,
  errors,
}) => {
  await queue();
  await mopidy("core.playback.play");
  await open(page);
  const other = await another("Line");
  const both = [page, other];
  for (const open of both) {
    await expect(pause(open)).toBeVisible();
    // A reload would lose this.
    await open.evaluate(() => {
      Object.assign(globalThis, { notReloaded: true });
    });
  }

  expect(errors).toEqual([]);
  await stopMopidy();
  for (const open of both) {
    await expect(open.getByText("Reconnecting…")).toBeVisible();
  }
  await startMopidy();
  // The page waits up to 10 s between two tries.
  for (const open of both) {
    await expect(open.getByText("Reconnecting…")).toHaveCount(0, {
      timeout: 15_000,
    });
    // Mopidy has forgotten the queue, and so has the page.
    await expect(play(open)).toHaveAttribute("aria-disabled", "true");
  }
  // Failed requests to the stopped server.
  errors.length = 0;

  await openQueue(page);
  await expect(page.getByText("The queue is empty")).toBeVisible();
  await queue();
  await mopidy("core.mixer.set_volume", { volume: 30 });
  for (const open of both) {
    await expect(volume(open)).toHaveValue("30");
    await expect(queued(open)).toHaveCount(3);
  }
  await press(play(page));
  for (const open of both) {
    await expect(pause(open)).toBeVisible();
    await expect(playing(open, "Tone A")).toBeVisible();
    expect(await open.evaluate(() => "notReloaded" in globalThis)).toBe(true);
  }
});

test("Songs that were heard stay played after a restart", async ({
  page,
  press,
  errors,
}) => {
  const state = () => mopidy("core.playback.get_state", {}, elsewhereUrl);
  await reset(elsewhereUrl);
  await queue(TONES.slice(0, 2), elsewhereUrl);
  await open(page, `${elsewhereUrl}/coffee/`);
  for (const title of ["Tone A", "Tone C sharp"]) {
    await press(title === "Tone A" ? play(page) : button(page, "Next song"));
    await expect(playing(page, title)).toBeVisible();
  }
  await press(position(page), await along(position(page), 0.8));
  await expect.poll(state, { timeout: 15_000 }).toBe("stopped");

  await stopMopidy("elsewhere");
  await startMopidy("elsewhere");
  // Failed requests to the stopped server.
  errors.length = 0;
  await page.reload();
  await openQueue(page);
  await expect(button(page, "Clear played")).toBeVisible();

  // The music has ended, so a song that is added plays.
  await press(button(page, "Add to queue again: Tone C sharp"));
  await expect(pause(page)).toBeVisible();
  await expect(playing(page, "Tone C sharp")).toBeVisible();
  await expect(queued(page)).toHaveText([
    /Tone A/,
    /Tone C sharp/,
    /Tone C sharp/,
  ]);
});
