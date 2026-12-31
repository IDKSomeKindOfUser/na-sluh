import { expect, test } from "@playwright/test";

const PRIVACY = "/privacy";
const EXTERNAL_LINKS = [
  "https://policies.google.com/privacy",
  "https://www.youtube.com/t/terms",
  "https://github.com/IDKSomeKindOfUser/na-sluh/issues",
] as const;

test("privacy page opens and names the three external links", async ({ page }) => {
  const response = await page.goto(PRIVACY);
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("Конфиденциальность — На слух");
  await expect(page.getByRole("heading", { level: 1, name: "Конфиденциальность" })).toBeVisible();

  const external = page.locator('main a[href^="http"]');
  await expect(external).toHaveCount(EXTERNAL_LINKS.length);
  for (const href of EXTERNAL_LINKS) {
    const link = page.locator(`main a[href="${href}"]`);
    await expect(link, href).toHaveCount(1);
    await expect(link, href).toHaveAttribute("href", href);
    await expect(link, href).toBeVisible();
  }
});

test("privacy page has no horizontal scroll and phone links are at least 44px tall", async ({
  page,
  hasTouch,
}) => {
  await page.goto(PRIVACY);
  await expect(page.getByRole("heading", { level: 1, name: "Конфиденциальность" })).toBeVisible();

  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, `privacy ${width}px`).toBeLessThanOrEqual(0);
  }

  test.skip(!hasTouch, "phone project only");
  for (const link of await page.locator("a").filter({ visible: true }).all()) {
    const box = await link.boundingBox();
    const label = await link.evaluate((node) => node.outerHTML.slice(0, 100));
    expect(box, label).not.toBeNull();
    expect(box?.height ?? 0, label).toBeGreaterThanOrEqual(44);
  }
});
