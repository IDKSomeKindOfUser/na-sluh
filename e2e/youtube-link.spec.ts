import { expect, test } from "@playwright/test";

const VIDEO_BOOK = "/item/piknik-na-obochine";
const VIDEO_TITLE = "Пикник на обочине";
const WATCH_URL = "https://www.youtube.com/watch?v=e2eVideo001";

test("YouTube book: one primary link to YouTube, no player and no requests to YouTube", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/youtube\.com|youtube-nocookie\.com/i.test(request.url())) requests.push(request.url());
  });

  await page.goto(VIDEO_BOOK);
  await expect(page.getByRole("heading", { level: 1, name: VIDEO_TITLE })).toBeVisible();

  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Слушать здесь/ })).toHaveCount(0);
  await expect(page.locator("button.book-go")).toHaveCount(0);

  const link = page.getByRole("link", { name: /Слушать на YouTube/ });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", WATCH_URL);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /\bnoopener\b/);
  await expect(link).toHaveAttribute("rel", /\bnoreferrer\b/);
  await expect(link).toContainText("Слушать на YouTube");
  await expect(link.locator(".i-out")).toBeVisible();
  const actions = page.locator("main .actions a.action");
  await expect(actions).toHaveCount(1);
  await expect(actions).toHaveAttribute("href", WATCH_URL);
  await expect(page.locator("main .video-note")).toContainText("АРДИС");

  await page.goto("/en/item/piknik-na-obochine");
  const english = page.getByRole("link", { name: /Listen on YouTube/ });
  await expect(english).toBeVisible();
  await expect(english).toHaveAttribute("href", WATCH_URL);
  await expect(english).toHaveAttribute("target", "_blank");

  expect(requests).toEqual([]);
});

test("YouTube card has no listen-here mark and here=1 does not list it", async ({ page }) => {
  await page.goto(`/catalog?q=${encodeURIComponent(VIDEO_TITLE)}`);
  const card = page.locator(`.patch .block[href="${VIDEO_BOOK}"]`);
  await expect(card).toBeVisible();
  await expect(card.locator(".cue")).toContainText("На Яндекс Книгах");
  await expect(card.locator(".cue .i-out")).toBeVisible();
  await expect(card).not.toContainText("Слушать здесь");

  await page.goto("/catalog?here=1");
  await expect(page.getByRole("heading", { level: 1, name: "Каталог" })).toBeVisible();
  await expect(page.locator(`.patch .block[href="${VIDEO_BOOK}"]`)).toHaveCount(0);
  await expect(page.locator(".patch .block").first()).toBeVisible();
});
