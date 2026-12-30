import { expect, test } from "@playwright/test";

const SITE = "https://na-sluh.vercel.app";

test("a page number past the end names the page that is shown", async ({ page }) => {
  await page.goto("/catalog?page=999");
  const shown = await page.getByText(/^Страница \d+ из \d+$/).innerText();
  const last = shown.split(" ").at(-1);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `${SITE}/catalog?page=${last}`,
  );
});

test("the first page has the plain catalogue address", async ({ page }) => {
  await page.goto("/catalog?page=1");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${SITE}/catalog`);
});

test("the private page asks not to be indexed", async ({ page }) => {
  await page.goto("/saved");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});
