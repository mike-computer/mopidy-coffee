import { expect, type Page } from "@playwright/test";

import { mopidy, queue, startMopidy, stopMopidy, TONES } from "./mopidy.ts";
import {
  button,
  closeSearch,
  open,
  openQueue,
  openSearch,
  popup,
  queued,
  test,
  volume,
} from "./page.ts";

const nameField = (page: Page) =>
  popup(page).getByRole("textbox", { name: "Name of the new playlist" });
const friday = (page: Page) =>
  popup(page).getByRole("button", { name: /^Friday/ });

test.afterEach(() => startMopidy());

test("A saved playlist is still whole after a restart", async ({
  page,
  press,
  errors,
}) => {
  await queue(TONES.slice(0, 2));
  await open(page);
  await openSearch(page);
  await press(button(popup(page), "Playlists"));
  await nameField(page).fill("Friday");
  await press(button(popup(page), "Save"));
  await expect(friday(page)).toBeVisible();

  await queue(TONES.slice(2));
  await nameField(page).fill("Friday");
  await press(button(popup(page), "Save"));
  await expect(
    popup(page).getByText("This name is taken. Choose another."),
  ).toBeVisible();
  // The playlist is as it was.
  const [saved] = (await mopidy("core.playlists.as_list")) as { uri: string }[];
  const items = await mopidy("core.playlists.get_items", { uri: saved!.uri });
  expect(items).toHaveLength(2);
  await closeSearch(page);
  // The refused name is logged by the browser, as a failed request.
  expect(errors.splice(0)).toEqual([expect.stringContaining("409")]);

  expect(errors).toEqual([]);
  await stopMopidy();
  await expect(page.getByText("Reconnecting…")).toBeVisible();
  await startMopidy();
  await expect(volume(page)).toBeEnabled();
  await expect(page.getByText("Reconnecting…")).toHaveCount(0);
  // Failed requests to the stopped server.
  errors.length = 0;

  await openSearch(page);
  await press(button(popup(page), "Playlists"));
  await press(friday(page));
  const songs = popup(page).getByRole("listitem");
  for (const title of ["Tone A", "Tone C sharp"]) {
    const song = songs.filter({ hasText: title });
    await expect(song).toContainText("Test Tones");
    await expect(song).toContainText("0:19");
  }
  await press(button(popup(page), "Add all to queue: Friday, 2 songs"));
  await closeSearch(page);

  await openQueue(page);
  await expect(queued(page)).toHaveText([/Tone A/, /Tone C sharp/]);
});
