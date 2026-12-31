import { expect, type Page, test } from "@playwright/test";

const VIDEO_BOOK = "/item/piknik-na-obochine";
const IFRAME_API_URL = "https://www.youtube.com/iframe_api";
const NOCOOKIE = "https://www.youtube-nocookie.com";
const WITH_LOGIN = "https://www.youtube.com";

// Every player refuses to play, as YouTube does when it asks to prove you are not a bot.
const FAKE_YT_API = `
(() => {
  window.__hosts = [];
  function Player(element, options) {
    window.__hosts.push(options.host);
    const api = { destroy() {} };
    setTimeout(() => options.events.onError({ data: 150, target: api }), 30);
    return api;
  }
  window.YT = { Player, loaded: 1 };
  const timer = setInterval(() => {
    if (typeof window.onYouTubeIframeAPIReady !== "function") return;
    clearInterval(timer);
    window.onYouTubeIframeAPIReady();
  }, 10);
})();
`;

const hosts = (page: Page) =>
  page.evaluate(() => (window as unknown as { __hosts?: string[] }).__hosts ?? []);

async function installYoutube(page: Page): Promise<void> {
  // The context, not the page: the sign-in tab must not reach the real network either.
  await page.context().route(
    (url) => /youtube|google/i.test(url.href),
    async (route) => {
      if (route.request().url() === IFRAME_API_URL) {
        await route.fulfill({
          status: 200,
          contentType: "application/javascript; charset=utf-8",
          body: FAKE_YT_API,
        });
        return;
      }
      await route.abort();
    },
  );
}

async function openPlayer(page: Page) {
  await page.goto(VIDEO_BOOK);
  await page.waitForLoadState("networkidle");
  await page.locator("button.book-go").first().click();
  const deck = page.getByRole("region", { name: "Плеер YouTube", exact: true });
  await expect(deck).toHaveAttribute("data-state", "unavailable");
  const expand = deck.getByRole("button", { name: "Развернуть плеер", exact: true });
  if (await expand.isVisible()) await expand.click();
  return deck;
}

test("sign-in link opens YouTube sign-in and the next player uses the signed-in host", async ({
  page,
}) => {
  await installYoutube(page);
  const deck = await openPlayer(page);
  expect(await hosts(page), "no sign-in asked: the player stays cookieless").toEqual([NOCOOKIE]);

  const signIn = deck.getByRole("link", { name: "Войти в YouTube", exact: true });
  await expect(signIn).toBeVisible();
  await expect(signIn).toHaveAttribute("target", "_blank");
  await expect(signIn).toHaveAttribute("href", /^https:\/\/accounts\.google\.com\/ServiceLogin\?/);
  const tab = page.context().waitForEvent("page");
  await signIn.click();
  await (await tab).close();

  await deck.getByRole("button", { name: "Повторить", exact: true }).click();
  await expect.poll(() => hosts(page)).toEqual([NOCOOKIE, WITH_LOGIN]);

  // The choice outlives the page.
  await page.reload();
  await openPlayer(page);
  await expect.poll(() => hosts(page)).toEqual([WITH_LOGIN]);
});

test("the signed-in player is allowed to load in a frame", async ({ page }) => {
  const response = await page.goto(VIDEO_BOOK);
  const csp = response?.headers()["content-security-policy"] ?? "";
  const frames = csp.split(";").find((part) => part.trim().startsWith("frame-src")) ?? "";
  expect(frames.trim().split(/\s+/)).toContain(WITH_LOGIN);
});
