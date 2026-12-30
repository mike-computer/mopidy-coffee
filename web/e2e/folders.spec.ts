import { expect, type Page } from "@playwright/test";

import {
  button,
  closeSearch,
  open,
  openQueue,
  openSearch,
  popup,
  queued,
  test,
} from "./page.ts";

/** The head of what is opened in the popup. */
const opened = (page: Page, name: string) =>
  popup(page).getByRole("heading", { level: 2, name, exact: true });

test("Songs of a folder lead to their album and artist, and back", async ({
  page,
  press,
}) => {
  await open(page);
  await openSearch(page);
  await press(button(popup(page), "Browse folders"));
  await expect(opened(page, "Folders")).toBeVisible();
  await press(button(popup(page), "Local media"));
  await expect(opened(page, "Local media")).toBeVisible();
  await press(button(popup(page), "Tracks"));
  await expect(opened(page, "Tracks")).toBeVisible();
  await press(button(popup(page), "Add to end: Tracks, 3 songs"));
  await expect(popup(page).getByText("In queue")).toHaveCount(3);

  // Back, one step at a time.
  await press(button(popup(page), "Back"));
  await expect(opened(page, "Local media")).toBeVisible();
  await press(button(popup(page), "Back"));
  await expect(opened(page, "Folders")).toBeVisible();
  await press(button(popup(page), "Back"));
  await expect(button(popup(page), "Browse folders")).toBeVisible();
  await closeSearch(page);

  await openQueue(page);
  await expect(queued(page)).toHaveCount(3);
  await press(queued(page).getByRole("button", { name: /^Tone C sharp/ }));
  const details = page.getByRole("dialog", { name: "Song details" });
  await expect(details).toContainText("local:track:2-554hz.ogg");
  await expect(button(details, "Test Tones")).toBeVisible();

  await press(button(details, "Dev Mopidy"));
  await expect(opened(page, "Dev Mopidy")).toBeVisible();
  await expect(popup(page).getByText("Album", { exact: true })).toBeVisible();
  await press(popup(page).getByRole("button", { name: /^Tone E/ }));
  await press(button(popup(page), "Test Tones"));
  await expect(opened(page, "Test Tones")).toBeVisible();
  await expect(popup(page).getByText("Artist", { exact: true })).toBeVisible();

  await press(button(popup(page), "Back"));
  await expect(opened(page, "Dev Mopidy")).toBeVisible();
  // The browser's own way back.
  await page.goBack();
  await expect(popup(page)).toHaveCount(0);
  await expect(queued(page)).toHaveCount(3);
});
