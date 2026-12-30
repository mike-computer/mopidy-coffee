import { expect } from "@playwright/test";

import { elsewhereUrl } from "../dev-mopidy.ts";
import { mopidy, queue, reset } from "./mopidy.ts";
import {
  chooseLook,
  open,
  openQueue,
  pause,
  play,
  playing,
  queued,
  test,
} from "./page.ts";

const TITLES = [/Tone A/, /Tone C sharp/, /Tone E/];

test("The look can be changed while a song plays, and is remembered", async ({
  page,
  press,
}) => {
  await queue();
  await mopidy("core.playback.play");
  await open(page);

  await chooseLook(page, "Line");
  await expect(playing(page, "Tone A")).toBeVisible();
  await expect(queued(page)).toHaveText(TITLES);
  await press(pause(page));
  await expect(play(page)).toBeVisible();

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-template", "line");
  await chooseLook(page, "Pour");
  await press(play(page));
  await expect(pause(page)).toBeVisible();
  await openQueue(page);
  await expect(queued(page)).toHaveText(TITLES);
});

test("The page works at another path and leaves other pages alone", async ({
  page,
  press,
  request,
}) => {
  await reset(elsewhereUrl);
  await queue(undefined, elsewhereUrl);

  await open(page, `${elsewhereUrl}/coffee/`);
  await press(play(page));
  await expect(pause(page)).toBeVisible();
  await expect
    .poll(() => mopidy("core.playback.get_state", {}, elsewhereUrl))
    .toBe("playing");

  // The root stays Mopidy's own, which leads to its pages.
  const root = await request.get(`${elsewhereUrl}/`, { maxRedirects: 0 });
  expect(root.status()).toBe(302);
  expect(root.headers().location).toBe("/mopidy/");
  const mopidyPage = await request.get(`${elsewhereUrl}/mopidy/`);
  expect(mopidyPage.ok()).toBe(true);
});
