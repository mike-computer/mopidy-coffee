import { expect } from "@playwright/test";

import { mopidy, queue, startMopidy, stopMopidy } from "./mopidy.ts";
import {
  open,
  openQueue,
  pause,
  play,
  playing,
  queued,
  test,
  volume,
} from "./page.ts";

test.afterEach(startMopidy);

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
