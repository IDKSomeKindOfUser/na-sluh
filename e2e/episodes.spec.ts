import { expect, test } from "@playwright/test";

const PODCAST = "/item/podkast-o-mashinnom-obuchenii";
const AUDIOBOOK = "/item/ohota-na-elektroovets";

const LONG_TITLE =
  "Тестовый выпуск с очень длинным заголовком оченьдлинноесловобезпробеловоченьдлинноесловобезпробеловоченьдлинноесловобезпробелов";

const NEWEST = [
  {
    title: "Тестовый выпуск 7",
    details: "7 января 2026 · 2 ч",
    url: "https://example.org/e2e/podcast-7",
  },
  {
    title: "Тестовый выпуск 6",
    details: "6 января 2026 · 1 ч 15 мин",
    url: "https://example.org/e2e/podcast-6",
  },
  {
    title: "Тестовый выпуск 5",
    details: "5 января 2026",
    url: "https://example.org/e2e/podcast-5",
  },
  {
    title: LONG_TITLE,
    details: "4 января 2026 · 1 ч",
    url: "https://example.org/e2e/podcast-4",
  },
  {
    title: "Тестовый выпуск 3",
    details: "3 января 2026 · 1 мин",
    url: "https://example.org/e2e/podcast-3",
  },
];

test("podcast page shows the five newest published episodes as outbound links", async ({
  page,
}) => {
  await page.goto(PODCAST);
  const section = page.getByRole("region", { name: "Свежие выпуски" });
  await expect(section).toBeVisible();
  await expect(section.getByRole("heading", { level: 2, name: "Свежие выпуски" })).toBeVisible();

  const rows = section.getByRole("listitem");
  await expect(rows).toHaveCount(5);
  await expect(section.getByRole("link")).toHaveCount(5);

  for (const [index, episode] of NEWEST.entries()) {
    const row = rows.nth(index);
    await expect(row.getByText(episode.title, { exact: true })).toBeVisible();
    await expect(row.locator(".fresh-meta")).toHaveText(episode.details);
    const link = row.getByRole("link");
    await expect(link).toHaveAttribute("href", episode.url);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /\bnoopener\b/);
    await expect(link).toHaveAccessibleName(
      `${episode.title} · ${episode.details} (в новой вкладке)`,
    );
    const box = await link.boundingBox();
    expect(box, episode.title).not.toBeNull();
    expect(box?.height ?? 0, episode.title).toBeGreaterThanOrEqual(44);
  }

  await expect(page.getByText("Тестовый выпуск на проверке")).toHaveCount(0);
  await expect(page.getByText("Тестовый выпуск отклонённый")).toHaveCount(0);
  await expect(page.getByText("Тестовый выпуск 1", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Тестовый выпуск 2", { exact: true })).toHaveCount(0);

  const also = await page.getByRole("heading", { level: 2, name: "Где ещё" }).boundingBox();
  const fresh = await page.getByRole("heading", { level: 2, name: "Свежие выпуски" }).boundingBox();
  const similar = await page.getByRole("heading", { level: 2, name: "Похожее" }).boundingBox();
  expect(also).not.toBeNull();
  expect(fresh).not.toBeNull();
  expect(similar).not.toBeNull();
  expect(fresh?.y ?? 0).toBeGreaterThan(also?.y ?? 0);
  expect(similar?.y ?? 0).toBeGreaterThan(fresh?.y ?? 0);
});

test("episode rows stay inside the viewport without horizontal overflow", async ({ page }) => {
  await page.goto(PODCAST);
  await expect(page.getByRole("heading", { level: 2, name: "Свежие выпуски" })).toBeVisible();
  await expect(page.getByText(LONG_TITLE, { exact: true })).toBeVisible();

  const width = page.viewportSize()?.width ?? 0;
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(width);
});

test("audiobook page has no fresh episodes heading", async ({ page }) => {
  const response = await page.goto(AUDIOBOOK);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Охота на электроовец" })).toBeVisible();
  await expect(page.locator(".meta")).toContainText("Аудиокнига");
  await expect(page.getByRole("heading", { name: "Свежие выпуски" })).toHaveCount(0);
});
