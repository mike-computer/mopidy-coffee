import { expect, test } from "@playwright/test";

test("the page loads from Mopidy without console errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("./");

  await expect(page.getByRole("heading")).toHaveText("Mopidy Coffee");
  expect(errors).toEqual([]);
});

test("the version endpoint answers", async ({ request }) => {
  const response = await request.get("./api/version");

  expect(response.ok()).toBe(true);
  expect(await response.json()).toHaveProperty("version");
});
