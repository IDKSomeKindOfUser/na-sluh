import { expect, test } from "@playwright/test";

const BOOK = "https://akniga.org/markov-sergey-ohota-na-elektroovec";

test("an akniga book opens in one window beside the site", async ({ page, context }) => {
  // No real requests to akniga from tests.
  await context.route("https://akniga.org/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>akniga</title>" }),
  );
  await page.goto(`/catalog?q=${encodeURIComponent("Охота на электроовец")}`);
  await page
    .getByRole("link", { name: /Охота на электроовец/ })
    .first()
    .click();
  await page.waitForURL("**/item/**");
  const listen = page.locator("main .actions").getByRole("link", { name: /akniga/ });
  const address = page.url();

  const opened = context.waitForEvent("page");
  await listen.click();
  const player = await opened;
  await player.waitForURL(`${BOOK}**`);
  expect(page.url()).toBe(address);
  expect(await player.evaluate(() => window.opener)).toBeNull();

  await listen.click();
  await player.waitForURL(`${BOOK}**`);
  expect(context.pages()).toHaveLength(2);
});
