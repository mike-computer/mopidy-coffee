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

  await expect(page.getByRole("heading")).toHaveText("Mopidy Coffee");
  await expect(page.getByRole("status")).toHaveText("Connected");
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
    context,
    page,
    request,
  }) => {
    const errors = collectErrors(page);
    const other = await context.newPage();
    for (const open of [page, other]) {
      await open.goto("./");
      await expect(open.getByText("The queue is empty")).toBeVisible();
    }

    await callMopidy(request, "core.tracklist.add", {
      uris: ["file:///music/1-440hz.ogg"],
    });

    for (const open of [page, other]) {
      await expect(open.getByText("1 song in the queue")).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
});
