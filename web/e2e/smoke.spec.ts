import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";

/** Change Mopidy the way another client would, without Mopidy Coffee. */
async function callMopidy(
  request: APIRequestContext,
  method: string,
  params: Record<string, unknown> = {},
) {
  const response = await request.post("./mopidy/rpc", {
    data: { jsonrpc: "2.0", id: 1, method, params },
  });
  expect(await response.json()).toHaveProperty("result");
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test("the page connects to Mopidy without console errors", async ({ page }) => {
  const errors = collectErrors(page);

  await page.goto("./");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Mopidy Coffee",
  );
  // On a phone the queue of the default look is a sheet over the page.
  await page.goto("./#/queue");

  await expect(page.getByText("The queue is empty")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the version endpoint answers", async ({ request }) => {
  const response = await request.get("./api/version");

  expect(response.ok()).toBe(true);
  expect(await response.json()).toHaveProperty("version");
});

test.describe("with a queue", () => {
  test.beforeEach(({ request }) => callMopidy(request, "core.tracklist.clear"));
  test.afterEach(({ request }) => callMopidy(request, "core.tracklist.clear"));

  test("a song that is added elsewhere appears on every open page", async ({
    browser,
    page,
    request,
  }) => {
    // A second device, which has chosen the other look.
    const context = await browser.newContext();
    const other = await context.newPage();
    const errors = [page, other].map(collectErrors);
    await other.goto("./");
    await other.getByRole("button", { name: "Change look" }).first().click();
    await other.getByRole("button", { name: /^Line/ }).click();
    await other.getByRole("button", { name: "Close" }).last().click();
    await other.goto("./#/queue");
    await page.goto("./#/queue");
    for (const [open, look] of [
      [page, "pour"],
      [other, "line"],
    ] as const) {
      await expect(open.locator("html")).toHaveAttribute("data-template", look);
      await expect(open.getByText("The queue is empty")).toBeVisible();
    }

    await callMopidy(request, "core.tracklist.add", {
      uris: ["file:///music/1-440hz.ogg"],
    });

    for (const open of [page, other]) {
      await expect(
        open.getByRole("listitem").filter({ hasText: "Tone A" }),
      ).toBeVisible();
    }
    expect(errors.flat()).toEqual([]);
    await context.close();
  });
});
